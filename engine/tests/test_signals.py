import json

import numpy as np
import pandas as pd
import pytest

from engine import config as C
from engine import signals as S
from engine.validate import check_signals


def night(date, hours=8.0, hr=60.0, rmssd=50.0):
    return {"date": date, "sleep_hours": hours, "sleep_hr": hr, "sleep_rmssd": rmssd}


def dates(n, start="2026-12-01"):
    return [d.strftime("%Y-%m-%d") for d in pd.date_range(start, periods=n)]


def test_thresholds_are_the_published_values():
    assert C.NIGHT_HR_RISE_BPM == 4 and C.NIGHT_HR_CONSECUTIVE == 2      # Alavi 2022 (NightSignal)
    assert C.SLEEP_MIN_HOURS == 7                                         # Watson 2015
    assert C.REST_HR_HIGH_BPM == 100                                      # AHA / Mayo Clinic
    assert C.RHYTHM_SEGMENT_BEATS == 64 and C.RHYTHM_NRMSSD == 0.115      # Lee 2013


def test_night_heart_rate_waits_for_seven_nights():
    rows = [night(d) for d in dates(5)] + [night("2026-12-06", hr=70)]
    signal = S.night_hr_signal(rows)
    assert signal["status"] == "collecting" and signal["have"] == 6 and signal["events"] == []


def test_night_heart_rate_needs_two_nights_in_a_row_four_above():
    base = [night(d) for d in dates(7)]
    one = S.night_hr_signal(base + [night("2026-12-08", hr=66)])
    assert one["status"] == "clear"
    two = S.night_hr_signal(base + [night("2026-12-08", hr=66), night("2026-12-09", hr=66)])
    assert two["status"] == "flag" and two["events"][-1]["date"] == "2026-12-09"
    small = S.night_hr_signal(base + [night("2026-12-08", hr=63.5), night("2026-12-09", hr=63.5)])
    assert small["status"] == "clear"
    gap = S.night_hr_signal(base + [night("2026-12-08", hr=66), night("2026-12-10", hr=66)])
    assert gap["status"] == "clear"


def test_short_sleep_needs_more_than_half_the_days():
    assert S.sleep_signal([night(d, hours=6) for d in dates(2)])["status"] == "collecting"
    half = [night(d, hours=h) for d, h in zip(dates(4), [6, 6, 7.5, 8])]
    assert S.sleep_signal(half)["status"] == "clear"
    most = [night(d, hours=h) for d, h in zip(dates(4), [6, 6, 6.9, 8])]
    signal = S.sleep_signal(most)
    assert signal["status"] == "flag" and len(signal["events"]) == 3
    assert S.sleep_signal([night(d, hours=7.0) for d in dates(4)])["status"] == "clear"


def hourly(hrs, steps, asleep=None, workout=None, start="2026-12-01T12:00:00-06:00"):
    ts = pd.date_range(start, periods=len(hrs), freq="h")
    frame = pd.DataFrame({
        "alias": "A", "timestamp": [t.isoformat() for t in ts], "hr": hrs, "rmssd": 50.0, "steps": steps,
        "temp": 30.0, "asleep": asleep or [False] * len(hrs), "workout": workout or [False] * len(hrs),
    })
    return S.load_table(frame)


def test_rest_heart_rate_needs_still_hours_in_a_row():
    # Above 100 while walking, or for one still hour, is not a card.
    rows = hourly([105, 80, 110, 80], [50, 50, 2000, 50])
    assert S.rest_hr_signal(rows, [])["status"] == "clear"
    rows = hourly([80, 104, 106, 80], [50, 10, 0, 50])
    signal = S.rest_hr_signal(rows, [])
    assert signal["status"] == "flag" and signal["events"][0]["hours"] == 2
    # A detected workout hour does not count, and exactly 100 is not above 100.
    assert S.rest_hr_signal(hourly([104, 106], [10, 0], workout=[True, False]), [])["status"] == "clear"
    assert S.rest_hr_signal(hourly([100, 100], [0, 0]), [])["status"] == "clear"


def test_rest_heart_rate_skips_active_hours_and_the_hour_after():
    rows = hourly([104, 106, 106, 80], [10, 0, 0, 50])
    active = [{"t": "2026-12-01T12:00:00-06:00", "state": "active"}]
    # 12:00 is Active and 13:00 follows it, so only 14:00 is left: one hour is not a card.
    assert S.rest_hr_signal(rows, [], active)["status"] == "clear"
    assert S.rest_hr_signal(rows, [], [])["status"] == "flag"
    after_workout = hourly([120, 104, 106], [10, 0, 0], workout=[True, False, False])
    assert S.rest_hr_signal(after_workout, [], [])["status"] == "clear"


def test_rest_heart_rate_card_drops_to_history_after_a_day():
    rows = hourly([104, 106] + [70] * 30, [0, 0] + [50] * 30)
    signal = S.rest_hr_signal(rows, [])
    assert signal["status"] == "clear" and len(signal["events"]) == 1


def beats(intervals_ms, start="2026-12-01T12:00:00Z"):
    seconds = np.cumsum(np.asarray(intervals_ms, float)) / 1000.0
    return pd.DataFrame({"ts": pd.Timestamp(start) + pd.to_timedelta(seconds, unit="s"), "ibi_ms": intervals_ms})


def test_beat_runs_split_on_gaps():
    frame = beats([800] * 10)
    seconds = frame["ts"].astype("int64").to_numpy() / 1e9
    seconds[5:] += 30
    assert [len(r) for r in S.beat_runs(seconds, frame["ibi_ms"])] == [5, 5]


def test_rhythm_screen():
    assert S.rhythm_signal(None)["status"] == "unavailable"
    assert S.rhythm_signal(beats([800] * 100))["status"] == "collecting"      # one 64-beat run only
    steady = [800 + (10 if i % 2 else -10) for i in range(64 * 6)]
    signal = S.rhythm_signal(beats(steady))
    assert signal["status"] == "clear" and signal["segments"] == 6 and signal["segments_over"] == 0
    rng = np.random.default_rng(0)
    uneven = list(rng.uniform(450, 1200, 64 * 6))
    signal = S.rhythm_signal(beats(uneven))
    assert signal["status"] == "flag" and signal["events"][0]["over"] == 6
    assert S.nrmssd([800, 820] * 32) == pytest.approx(20 / 810, rel=0.01)


def state_rows(n, state="rested", hr=70.0, days=4):
    rows = []
    for i in range(n):
        day = pd.Timestamp("2026-12-01") + pd.Timedelta(days=i % days)
        rows.append({"t": f"{day:%Y-%m-%d}T{10 + (i // days) % 12:02d}:00:00-06:00", "state": state,
                     "hr": hr + (i % 7), "rmssd": 50.0})
    return rows


def test_patterns_collect_until_enough_hours():
    thin = S.patterns(state_rows(10))
    assert thin["status"] == "collecting" and "Still collecting" in thin["headline"]
    assert all("hr" not in s for s in thin["states"])
    ready = S.patterns(state_rows(40))
    rested = next(s for s in ready["states"] if s["state"] == "rested")
    assert ready["status"] == "ready" and rested["ready"] and rested["hr"]["low"] <= rested["hr"]["median"] <= rested["hr"]["high"]
    assert rested["holdout_hr"]["hours"] == 40 and 0 <= rested["holdout_hr"]["share"] <= 1
    assert ready["latest"]["status"] in ("inside", "above", "below")
    high = S.patterns(state_rows(40) + [{"t": "2026-12-09T10:00:00-06:00", "state": "rested", "hr": 120.0, "rmssd": 40.0}])
    assert high["latest"]["status"] == "above"


def build_payload():
    table = hourly([70] * 48, [50] * 48, asleep=([False] * 12 + [True] * 8 + [False] * 4) * 2)
    return S.build_signals(table, {"A": state_rows(40)}, None)


def test_payload_passes_the_schema_and_wording_check():
    payload = build_payload()
    assert check_signals(payload) == []
    assert payload["people"]["A"]["signals"][0]["status"] == "collecting"
    assert {s["rule"] for s in payload["people"]["A"]["signals"]} == {r["id"] for r in S.RULES}
    json.dumps(payload)


def test_wording_check_catches_a_named_condition_and_an_identity():
    payload = build_payload()
    payload["people"]["A"]["signals"][0]["headline"] = "You have atrial fibrillation."
    assert any("condition" in p for p in check_signals(payload))
    payload = build_payload()
    payload["people"]["A"]["signals"][0]["detail"] = "someone@example.com"
    assert any("identity" in p for p in check_signals(payload))


def test_every_rule_says_what_to_do_and_names_a_source():
    for rule in S.RULES:
        assert rule["source"] and rule["source_url"].startswith("https://")
        assert "clinician" in rule["what_to_do"] and rule["our_choices"]


def minute_series(start, values):
    index = pd.date_range(start, periods=len(values), freq="min", tz=C.TIMEZONE)
    return pd.Series(values, index=index, dtype=float)


def test_exercise_without_steps_is_not_flagged():
    rows = hourly([110, 112], [0, 0])
    # Steady high heart rate below the moderate line: still counted, with the reason on the card.
    flat = minute_series("2026-12-01 12:05", [108, 110, 111]).combine_first(minute_series("2026-12-01 13:05", [111, 112, 113]))
    signal = S.rest_hr_signal(rows, [], [], flat, 125.0)
    assert signal["status"] == "flag" and signal["flag_key"] == "rest_hr_high:2026-12-01:awake"
    assert "steady high heart rate" in signal["detail"]
    assert all(not c["exercise_likely"] for c in signal["hours_checked"])
    # Heart rate reaching the moderate-exercise line in two recorded minutes: read as exercise.
    sets = minute_series("2026-12-01 12:05", [108, 130, 135]).combine_first(minute_series("2026-12-01 13:05", [111, 128, 131]))
    signal = S.rest_hr_signal(rows, [], [], sets, 125.0)
    assert signal["status"] == "clear" and signal["events"] == []
    assert [c["basis"] for c in signal["hours_checked"]] == ["minute_heart_rate"] * 2
    assert all(c["exercise_likely"] for c in signal["hours_checked"]) and "looked like exercise" in signal["context"]
    # One minute alone is not enough.
    one = minute_series("2026-12-01 12:05", [108, 130, 110]).combine_first(minute_series("2026-12-01 13:05", [111, 112, 113]))
    assert S.rest_hr_signal(rows, [], [], one, 125.0)["status"] == "flag"


def test_minute_heart_rate_needs_enough_beats():
    series = S.minute_heart_rate(beats([600] * 30 + [1000] * 3))
    assert len(series) == 1 and series.iloc[0] == pytest.approx(100.0)
    assert S.minute_heart_rate(None) is None


def test_dismiss_labels():
    by_id = {r["id"]: r for r in S.RULES}
    assert by_id["rest_hr_high"]["dismiss"]["label"] == "This was exercise"
    assert by_id["sleep_short"]["dismiss"] is None


def test_self_rating_scale_and_comparison():
    assert [x["value"] for x in S.SELF_RATING["scale"]] == list(range(1, 10))
    assert S.SELF_RATING["scale"][8]["label"].startswith("Very sleepy")
    few = S.compare_ratings([{"felt": 7, "predicted": 6.0}] * 4 + [{"felt": 3, "predicted": None}])
    assert few["ready"] is False and few["pairs"] == 4 and few["ratings"] == 5
    done = S.compare_ratings([{"felt": 7, "predicted": 6.0}] * 3 + [{"felt": 8, "predicted": 5.0}] * 2)
    assert done["ready"] and done["mean_difference"] == pytest.approx(1.8) and done["close"] == 3
    assert done["direction"] == "sleepier" and "not a validation" in S.SELF_RATING["caveat"]


def test_onset_check_counts_sleep_near_the_first_predicted_seven():
    # Two days: asleep 00:00-07:59, awake 08:00-23:59. The model first predicts 7 late in the evening.
    table = hourly([70] * 72, [50] * 72, asleep=([True] * 8 + [False] * 16) * 3, start="2026-12-01T00:00:00-06:00")
    result = S.onset_check(table)
    assert result["nights"]["periods"] == 2 and result["all"]["periods"] == 2
    assert 0 <= result["nights"]["close"] <= 2 and "recorded nights" in result["sentence"]
    assert "not a validation" in result["caveat"]
    # A nap at 14:00 is a period but not a night.
    nap = ([True] * 8 + [False] * 6 + [True] * 2 + [False] * 8) * 2
    result = S.onset_check(hourly([70] * 48, [50] * 48, asleep=nap, start="2026-12-01T00:00:00-06:00"))
    assert result["all"]["periods"] > result["nights"]["periods"]


def test_possibly_asleep_needs_all_three_conditions():
    rows = [{"t": f"2026-12-0{1 + i // 8}T0{i % 8}:00:00-06:00", "state": "asleep", "hr": 55 + i % 5, "steps": 0}
            for i in range(32)]
    usual = ["asleep"] * 8 + ["rested"] * 16
    check = S.asleep_range(rows, usual)
    assert check["usual_hours"] == list(range(8)) and 55 <= check["hr_high"] <= 59
    assert S.possibly_asleep({"hr": 56, "steps": 0, "hour": 5}, check)
    assert not S.possibly_asleep({"hr": 56, "steps": 12, "hour": 5}, check)
    assert not S.possibly_asleep({"hr": 75, "steps": 0, "hour": 5}, check)
    assert not S.possibly_asleep({"hr": 56, "steps": 0, "hour": 15}, check)
    assert S.asleep_range(rows[:10], usual) is None and not S.possibly_asleep({"hr": 56, "steps": 0, "hour": 5}, None)
