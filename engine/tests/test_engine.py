import copy
import json

import pandas as pd
import pytest

from engine import config as C
from engine import alertness as tpm
from engine.labels import label_nodes, rule_state, sleep_only_state
from engine.place import place
from engine.table import normalise
from engine.validate import check

from .conftest import make_table


def node(**overrides):
    base = {
        "z": {"hr": 0.0, "rmssd": 0.0, "steps": 0.0, "temp": 0.0, "hours_awake": 0.0},
        "steps": 200.0, "hr_reserve": 0.1, "hrv_z": -0.2, "hr_z": 0.2, "hr_excess_z": 0.0,
        "effective_awake": 6.0, "post_workout_share": 0.0, "clock_cos": 0.5, "kss": 4.0,
    }
    base["z"].update(overrides.pop("z", {}))
    base.update(overrides)
    return base


STRAINED = {"hrv_z": -0.8, "hr_excess_z": 0.7}


# ---- state rules -----------------------------------------------------------

def test_rules_cover_the_four_states():
    assert rule_state(node(steps=1400)) == "active"
    assert rule_state(node(**STRAINED)) == "recovering"
    assert rule_state(node(**STRAINED, effective_awake=17, kss=7.5)) == "fatigued"
    assert rule_state(node(hrv_z=0.9, hr_z=-0.8)) == "rested"
    assert rule_state(node()) is None


def test_thresholds_are_the_published_values():
    assert C.CRITICAL_WAKE_HOURS == 15.84 and C.SLEEP_NEED_HOURS == 8.16   # Van Dongen 2003
    assert C.SWC_SD == 0.5                                                 # Buchheit 2014
    assert C.RECOVERY_WINDOW_HOURS == 24                                   # Stanley 2013
    assert C.MODERATE_CADENCE == 100                                       # Tudor-Locke 2018


def test_fatigue_needs_strain_and_the_critical_wake_period():
    # Long awake but HRV fine: the common late-evening case in the real data.
    assert rule_state(node(hrv_z=1.0, hr_z=-1.0, effective_awake=17)) == "rested"
    # Strained but not past 15.84 h: recovering, never rested.
    assert rule_state(node(**STRAINED, effective_awake=15.0)) == "recovering"
    # A change smaller than the smallest worthwhile change is not strain.
    assert rule_state(node(hrv_z=-0.4, hr_excess_z=0.9, effective_awake=18)) is None


def test_three_process_model_matches_its_published_defaults():
    # Awake: 16 h after waking at S = 14, S has fallen to about 9.
    assert tpm.s_awake(14.0, 16) == pytest.approx(2.4 + 11.6 * 0.5685, abs=0.01)
    # Asleep: 8 h from the default retiring value brings S back to about 14,
    # which is how the paper defines the recovery rate.
    assert tpm.s_asleep(7.96, 8) > 13.5
    # Below the breakpoint recovery is a straight line, never faster.
    assert tpm.s_asleep(8.0, 1) - 8.0 == pytest.approx(0.3813 * (14.3 - 12.2), abs=1e-6)
    # C peaks at 16.8 h with amplitude 2.5; U is lowest 3 h earlier.
    assert tpm.process_c(16.8) == pytest.approx(2.5)
    assert tpm.process_c(4.8) == pytest.approx(-2.5)
    assert tpm.process_u(13.8) == pytest.approx(-1.0)
    # KSS = 10.6 - 0.6 x alertness, kept within 1..9.
    assert tpm.kss(6.0) == pytest.approx(7.0)
    assert tpm.kss(30.0) == 1.0 and tpm.kss(-5.0) == 9.0
    assert tpm.fatigue_risk(7.0) == pytest.approx(C.FATIGUE_RISK_THRESHOLD)


def test_same_time_awake_is_sleepier_at_night_than_in_the_afternoon():
    s = tpm.s_awake(14.0, 17)
    assert tpm.kss(tpm.alertness(s, 4.0)) >= C.KSS_SEVERE
    assert tpm.kss(tpm.alertness(s, 17.0)) < C.KSS_SEVERE


def test_alertness_is_empty_until_the_first_observed_sleep():
    table = normalise(make_table())
    out = tpm.add_alertness(table)
    for _, rows in out.groupby("person"):
        first_sleep = rows["asleep"].to_numpy().argmax()
        assert rows["kss"].iloc[:first_sleep].isna().all()
        awake_after = rows.iloc[first_sleep:]
        awake_after = awake_after[~awake_after["asleep"]]
        assert awake_after["kss"].between(1, 9).all()
    assert out.loc[out["asleep"], "kss"].isna().all()


def test_strained_and_long_awake_needs_predicted_severe_sleepiness_to_be_fatigued():
    past = dict(STRAINED, effective_awake=17)
    assert rule_state(node(**past, kss=7.4)) == "fatigued"
    assert rule_state(node(**past, kss=6.0)) == "recovering"
    assert rule_state(node(**past, kss=float("nan"))) == "recovering"


def test_sleep_only_baseline_ignores_the_body_clock():
    # It is the S-only comparison, so it takes no circadian input at all.
    import inspect

    assert list(inspect.signature(sleep_only_state).parameters) == [
        "asleep", "hours_awake", "sleep_hours"
    ]


def test_timeline_and_people_carry_the_circadian_fields(built):
    files, _ = built
    for rows in files["timeline.json"].values():
        for row in rows:
            if row["state"] == "asleep":
                assert row["fatigue_risk"] is None and row["clock_cos"] is None
            else:
                assert -1 <= row["clock_cos"] <= 1 and 0 <= row["body_clock"] < 24
                if row["kss"] is not None:
                    assert row["fatigue_risk"] == pytest.approx(row["kss"] / 7, abs=0.001)
                    assert (row["fatigue_risk"] >= 1) == (row["kss"] >= 7)
                else:
                    assert row["fatigue_risk"] is None
    for person in files["people.json"]:
        assert set(person["circadian"]) == {"phi", "baseline", "amp", "d", "source"}
        assert person["circadian"]["source"] == "own"


def test_heart_rate_alone_can_make_a_circle_active():
    # Cycling or weights: few steps, heart rate at moderate intensity.
    assert rule_state(node(steps=150, hr_reserve=0.45)) == "active"
    # Strain and late-night fatigue sit far below 40% of reserve and are untouched.
    assert rule_state(node(**STRAINED, hr_reserve=0.2)) == "recovering"
    assert rule_state(node(**STRAINED, hr_reserve=0.15, effective_awake=17, kss=7.5)) == "fatigued"
    assert C.MODERATE_HRR == 0.40 and C.HRMAX == 208 - 0.7 * C.ASSUMED_AGE


def test_resting_hr_and_moderate_threshold():
    from engine.table import moderate_hr

    table = normalise(make_table(people=("A",), days=2))
    rest = table["hr_rest"].iloc[0]
    assert rest == pytest.approx(table.loc[table["asleep"], "hr"].median())
    assert moderate_hr(60) == pytest.approx(60 + 0.4 * (C.HRMAX - 60))
    assert not table.loc[table["asleep"], "active_by_hr"].any()


def test_hour_at_moderate_heart_rate_without_steps_is_placed_active():
    from engine.build import build

    raw = make_table()
    target = (raw["alias"] == "B") & raw["timestamp"].str.startswith("2026-12-02T13")
    raw.loc[target, ["hr", "steps", "rmssd"]] = [135.0, 20, 18.0]
    files, _ = build(normalise(raw))
    row = next(r for r in files["timeline.json"]["B"] if r["t"].startswith("2026-12-02T13"))
    assert row["state"] == "active" and row["steps"] == 20
    assert check(files) == []
    person = next(p for p in files["people.json"] if p["alias"] == "B")
    assert person["hr_rest"] < person["hr_moderate"] < 135
    assert files["map.json"]["hr_moderate"] > 0


def test_unmatched_circle_takes_nearest_labelled_state():
    nodes = [
        node(hrv_z=1.0, hr_z=-1.0, z={"rmssd": 1.0, "hr": -1.0}),
        node(steps=2500, z={"steps": 2.0, "hr": 1.5}),
        node(z={"rmssd": 0.4, "hr": 0.1}),  # no rule fires; closest to the rested one
    ]
    label_nodes(nodes)
    assert [n["state"] for n in nodes] == ["rested", "active", "rested"]
    assert nodes[2]["labelled_by"] == "nearest"


def test_sleep_only_baseline():
    assert sleep_only_state(True, None, 7) == "asleep"
    assert sleep_only_state(False, 3, 7.5) == "rested"
    assert sleep_only_state(False, 15.5, 8.5) == "rested"
    assert sleep_only_state(False, 16, 8.5) == "fatigued"     # past 15.84 h awake
    assert sleep_only_state(False, 12, 4) == "fatigued"       # 12 + (8.16 - 4) > 15.84
    assert sleep_only_state(False, 11, 7) == "rested"
    assert sleep_only_state(False, float("nan"), float("nan")) == "rested"


# ---- placement -------------------------------------------------------------

MAP = {
    "scaling": {
        "features": C.FEATURES,
        "mean": {"hr": 80, "rmssd": 40, "steps": 400, "temp": 31, "hours_awake": 8},
        "std": {"hr": 10, "rmssd": 15, "steps": 600, "temp": 1, "hours_awake": 5},
    },
    "nodes": [
        {"id": "n0", "state": "rested",
         "center": {"hr": -1, "rmssd": 1, "steps": -0.5, "temp": 0, "hours_awake": -1}},
        {"id": "n1", "state": "active",
         "center": {"hr": 1.5, "rmssd": -1, "steps": 3, "temp": 0, "hours_awake": 0}},
        {"id": "n2", "state": "fatigued",
         "center": {"hr": 0.5, "rmssd": -1.2, "steps": -0.5, "temp": 1, "hours_awake": 1.6}},
    ],
}


def test_place_puts_a_workout_on_the_active_circle():
    quiet = place({"hr": 70, "rmssd": 55, "steps": 100, "temp": 31, "hours_awake": 3}, MAP)
    workout = place({"hr": 96, "rmssd": 25, "steps": 2300, "temp": 31, "hours_awake": 8}, MAP)
    assert quiet["node"] == "n0" and quiet["state"] == "rested"
    assert workout["node"] == "n1" and workout["state"] == "active"


def test_place_works_with_missing_features_and_needs_heart_rate():
    live = place({"hr": 86, "rmssd": 21, "hours_awake": 17}, MAP)  # no temp, no steps
    assert live["node"] == "n2"
    assert place({"rmssd": 21, "steps": 10}, MAP)["node"] is None
    assert place({"hr": float("nan"), "rmssd": 21}, MAP)["node"] is None
    quiet = {"hr": 70, "rmssd": 55, "steps": 100, "temp": 31, "hours_awake": 3}
    assert place(quiet, MAP, states=["active"])["node"] == "n1"


def test_place_uses_own_stats_when_given():
    reading = {"hr": 70, "rmssd": 55, "steps": 100, "temp": 31, "hours_awake": 3}
    own = copy.deepcopy(MAP["scaling"])
    own["mean"]["hr"], own["mean"]["rmssd"] = 55, 80  # for this person 70 bpm is high
    assert place(reading, MAP)["node"] == "n0"
    assert place(reading, MAP, own)["node"] != "n0"


# ---- table -----------------------------------------------------------------

def test_hours_awake_and_asleep_rows():
    table = normalise(make_table(people=("A",), days=2))
    awake = table[~table["asleep"]]
    assert table.loc[table["asleep"], "hours_awake"].isna().all()
    first = awake[awake["hour"] == 11].iloc[0]
    assert first["hours_awake"] == pytest.approx(2.0)
    assert table["post_workout"].sum() == 9 + 9  # waking hours within 24 h of the day-0 workout


def test_hours_awake_falls_back_to_asleep_flags():
    raw = make_table(people=("A",), days=2).drop(columns=["wake_time", "sleep_onset"])
    table = normalise(raw)
    row = table[(table["hour"] == 11) & (table["date"] == "2026-12-01")].iloc[0]
    assert row["hours_awake"] == pytest.approx(2.0)


# ---- full build ------------------------------------------------------------

def test_build_passes_contract_check(built):
    files, _ = built
    assert check(files) == []


def test_map_shape(built):
    files, _ = built
    data = files["map.json"]
    assert [s["key"] for s in data["states"]] == C.STATE_KEYS
    assert data["scaling"]["features"] == C.FEATURES
    assert data["placement"] == data["scaling"]
    ids = [n["id"] for n in data["nodes"]]
    assert ids == [f"n{i}" for i in range(len(ids))]
    for n in data["nodes"]:
        assert 0 <= n["x"] <= 1 and 0 <= n["y"] <= 1
        assert set(n["center"]) == set(C.FEATURES)
        assert n["state"] in C.STATE_KEYS


def test_asleep_hours_have_no_node_and_strips_have_no_sleep_holes(built):
    files, _ = built
    for rows in files["timeline.json"].values():
        asleep = [r for r in rows if r["state"] == "asleep"]
        assert asleep and all(r["node"] is None for r in asleep)
        assert all(r["sleep_only_state"] == "asleep" for r in asleep)
        assert len(rows) == 4 * 24  # every hour of the synthetic days is present
        assert all(r["t"].endswith("-06:00") for r in rows)


def test_workout_hours_land_on_active_circles(built):
    files, _ = built
    workouts = [r for rows in files["timeline.json"].values() for r in rows if r["workout"]]
    assert workouts
    assert sum(r["state"] == "active" for r in workouts) / len(workouts) >= 0.9


def test_engine_finds_planted_fatigue_and_hrv_is_lower_there(built):
    files, _ = built
    rows = [r for rs in files["timeline.json"].values() for r in rs]
    fatigued = [r["rmssd"] for r in rows if r["state"] == "fatigued"]
    rested = [r["rmssd"] for r in rows if r["state"] == "rested"]
    assert fatigued and rested
    assert sum(fatigued) / len(fatigued) < sum(rested) / len(rested)


def test_now_and_people(built):
    files, _ = built
    now, people = files["now.json"], files["people.json"]
    assert {p["alias"] for p in now["people"]} == {p["alias"] for p in people} == set("ABCD")
    assert now["as_of"] == max(r[-1]["t"] for r in files["timeline.json"].values())
    for person in people:
        assert person["label"] == f"Participant {person['alias']}"
        assert len(person["usual_states"]) == 24
        assert person["usual_states"][3] == "asleep"
    for person in now["people"]:
        today = [r for r in files["timeline.json"][person["alias"]] if r["t"][:10] == now["as_of"][:10]]
        assert person["hours_fatigued_today"] == sum(r["state"] == "fatigued" for r in today)


def test_build_is_deterministic():
    from engine.build import build

    first, _ = build(normalise(make_table()))
    second, _ = build(normalise(make_table()))
    first["map.json"].pop("generated_at")
    second["map.json"].pop("generated_at")
    assert json.dumps(first, sort_keys=True) == json.dumps(second, sort_keys=True)


def test_thin_history_person_is_scaled_by_the_group(built_with_thin):
    files, extras = built_with_thin
    assert extras["thin"] == ["E"]
    entry = next(p for p in files["people.json"] if p["alias"] == "E")
    assert entry["scaled_by"] == "group"
    assert entry["circadian"]["source"] == "group"
    assert all(state is not None for state in entry["usual_states"])  # borrowed from the group
    assert files["timeline.json"]["E"], "thin-history person still gets placed"
    assert check(files) == []


# ---- validator -------------------------------------------------------------

def test_validator_rejects_identities_and_broken_shapes(built):
    files, _ = built
    leaked = copy.deepcopy(files)
    leaked["people.json"][0]["label"] = "Zz9fakeIdNotARealOne_0"
    assert any("people.json" in p for p in check(leaked))

    email = copy.deepcopy(files)
    email["now.json"]["people"][0]["note"] = "someone@example.com"
    assert any("identity" in p for p in check(email))

    wrong = copy.deepcopy(files)
    alias = next(iter(wrong["timeline.json"]))
    awake = next(r for r in wrong["timeline.json"][alias] if r["node"])
    awake["state"] = "asleep"
    assert check(wrong)

    missing = {k: v for k, v in files.items() if k != "now.json"}
    assert "now.json: missing" in check(missing)
