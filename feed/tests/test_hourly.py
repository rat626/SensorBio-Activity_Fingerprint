import numpy as np
import pandas as pd

from feed.hourly import build_person_hourly, clean_beats, hourly_hr_rmssd, sleep_columns

TZ = "America/Chicago"


def beat_run(start, ibis):
    """Consecutive beats: each timestamp is the previous one plus its interval."""
    stamps, now = [], pd.Timestamp(start, tz=TZ)
    for ibi in ibis:
        now += pd.Timedelta(milliseconds=ibi)
        stamps.append(now)
    return pd.DataFrame({"ts": stamps, "ibi_ms": ibis})


def minute_temps(start, minutes, value):
    stamps = pd.date_range(pd.Timestamp(start, tz=TZ), periods=minutes, freq="min")
    return pd.DataFrame({"ts": stamps, "temp_c": value})


def minute_steps(start, minutes, value):
    stamps = pd.date_range(pd.Timestamp(start, tz=TZ), periods=minutes, freq="min")
    return pd.DataFrame({"ts": stamps, "steps": value})


def test_hr_and_rmssd_from_clean_beats():
    ibis = [1000, 1050] * 30  # 60 beats, successive differences of 50 ms
    hourly = hourly_hr_rmssd(beat_run("2026-12-01 10:05", ibis), TZ)
    row = hourly.loc[pd.Timestamp("2026-12-01 10:00", tz=TZ)]
    assert abs(row["hr"] - 60000 / 1025) < 0.01
    assert abs(row["rmssd"] - 50) < 0.01
    assert row["n_pairs"] == 59 and row["n_beats"] == 60


def test_out_of_range_and_jumping_beats_are_dropped():
    beats = beat_run("2026-12-01 10:05", [1000] * 10 + [200] + [1000] * 5 + [1500] + [1000] * 10)
    cleaned = clean_beats(beats)
    assert not cleaned.loc[10, "valid"]            # 200 ms is not a heartbeat
    assert not cleaned.loc[16, "valid"]            # 50% jump from a neighbouring beat
    assert not cleaned.loc[11, "clean_pair"]       # pair with an invalid neighbour


def test_too_few_beats_gives_blank_hour():
    table = build_person_hourly("A", beats=beat_run("2026-12-01 10:05", [1000] * 10), tz=TZ,
                                steps=minute_steps("2026-12-01 10:00", 60, 0))
    assert table["hr"].isna().all() and table["rmssd"].isna().all()


def test_wear_filter_blanks_cold_still_hours_but_keeps_cold_moving_hours():
    beats = pd.concat([beat_run(f"2026-12-01 {h}:05", [900, 950] * 40) for h in (10, 11, 12)], ignore_index=True)
    temps = pd.concat([
        minute_temps("2026-12-01 10:00", 60, 32.0),   # worn
        minute_temps("2026-12-01 11:00", 60, 24.0),   # off the wrist, on a desk
        minute_temps("2026-12-01 12:00", 60, 26.0),   # cold wrist on a walk
    ], ignore_index=True)
    steps = pd.concat([
        minute_steps("2026-12-01 10:00", 60, 0),
        minute_steps("2026-12-01 11:00", 60, 0),
        minute_steps("2026-12-01 12:00", 60, 30),
    ], ignore_index=True)
    table = build_person_hourly("A", beats=beats, temps=temps, steps=steps, tz=TZ).set_index("timestamp")
    ten, eleven, twelve = (table.loc[pd.Timestamp(f"2026-12-01 {h}:00", tz=TZ)] for h in (10, 11, 12))
    assert ten["hr"] > 0 and ten["temp"] == 32.0
    assert np.isnan(eleven["hr"]) and np.isnan(eleven["rmssd"]) and np.isnan(eleven["temp"])
    assert twelve["hr"] > 0 and twelve["temp"] == 26.0 and twelve["steps"] == 1800


def test_hours_are_continuous_and_steps_sum():
    steps = pd.concat([minute_steps("2026-12-01 08:00", 30, 10), minute_steps("2026-12-01 11:00", 60, 5)], ignore_index=True)
    table = build_person_hourly("A", steps=steps, tz=TZ)
    assert list(table["timestamp"].dt.hour) == [8, 9, 10, 11]
    assert table["steps"].tolist()[0] == 300 and np.isnan(table["steps"].tolist()[1]) and table["steps"].tolist()[3] == 300
    assert not table["asleep"].any() and not table["workout"].any()


def test_sleep_columns_main_sleep_and_nap():
    hours = pd.date_range("2026-12-01 00:00", "2026-12-02 03:00", freq="h", tz=TZ).as_unit("ns")
    sleeps = pd.DataFrame({
        "onset": [pd.Timestamp("2026-12-01 01:20", tz=TZ), pd.Timestamp("2026-12-01 14:00", tz=TZ), pd.Timestamp("2026-12-02 00:45", tz=TZ)],
        "wake": [pd.Timestamp("2026-12-01 08:10", tz=TZ), pd.Timestamp("2026-12-01 15:00", tz=TZ), pd.Timestamp("2026-12-02 07:00", tz=TZ)],
        "night_hrv": [60, None, 55],
    })
    out = sleep_columns(hours, sleeps, TZ)
    at = lambda text: out.loc[pd.Timestamp(text, tz=TZ)]
    assert not at("2026-12-01 00:00")["asleep"] and pd.isna(at("2026-12-01 00:00")["wake_time"])
    assert at("2026-12-01 01:00")["asleep"]            # 40 of 60 minutes asleep
    assert not at("2026-12-01 08:00")["asleep"]        # only 10 minutes asleep
    assert at("2026-12-01 14:00")["asleep"]            # the nap counts as asleep
    # ...but a 60 minute nap does not reset the wake-up time
    assert at("2026-12-01 16:00")["wake_time"] == pd.Timestamp("2026-12-01 08:10", tz=TZ)
    assert at("2026-12-01 16:00")["sleep_onset"] == pd.Timestamp("2026-12-01 01:20", tz=TZ)
    # the next night takes over from the hour it starts in
    assert at("2026-12-02 00:00")["sleep_onset"] == pd.Timestamp("2026-12-02 00:45", tz=TZ)
    assert at("2026-12-02 02:00")["wake_time"] == pd.Timestamp("2026-12-02 07:00", tz=TZ)
    assert at("2026-12-01 23:00")["sleep_hours"] == (6 + 50 / 60)


def test_workout_from_sustained_brisk_steps_only():
    steps = pd.concat([
        minute_steps("2026-12-01 09:00", 60, 20),                                    # pottering: 1200 steps, never brisk
        minute_steps("2026-12-01 10:00", 25, 120), minute_steps("2026-12-01 10:25", 35, 0),   # 25 brisk minutes
        minute_steps("2026-12-01 11:00", 10, 130), minute_steps("2026-12-01 11:10", 50, 0),   # 10 brisk minutes
    ], ignore_index=True)
    table = build_person_hourly("A", steps=steps, tz=TZ)
    assert table["workout"].tolist() == [False, True, False]


def test_workout_from_hourly_step_totals_and_recorded_sessions():
    stamps = pd.date_range("2026-12-01 09:00", periods=4, freq="h", tz=TZ)
    steps = pd.DataFrame({"ts": stamps, "steps": [800, 3000, 500, 100]})
    workouts = pd.DataFrame({"start": [pd.Timestamp("2026-12-01 11:50", tz=TZ)], "end": [pd.Timestamp("2026-12-01 12:30", tz=TZ)]})
    table = build_person_hourly("A", steps=steps, workouts=workouts, tz=TZ)
    assert table["workout"].tolist() == [False, True, True, True]


def test_workout_from_raised_heart_rate_hour_but_never_while_asleep():
    resting = [beat_run(f"2026-12-01 {h:02d}:05", [1000, 1040] * 40) for h in range(8, 16)]
    hard = [beat_run("2026-12-01 16:05", [420, 430] * 60)]                # about 141 bpm
    night = [beat_run("2026-12-01 03:05", [420, 430] * 60)]               # same, but asleep
    beats = pd.concat(night + resting + hard, ignore_index=True)
    sleeps = pd.DataFrame({"onset": [pd.Timestamp("2026-12-01 01:00", tz=TZ)], "wake": [pd.Timestamp("2026-12-01 07:00", tz=TZ)]})
    table = build_person_hourly("A", beats=beats, sleeps=sleeps, tz=TZ).set_index("timestamp")
    assert table.loc[pd.Timestamp("2026-12-01 16:00", tz=TZ), "workout"]
    assert not table.loc[pd.Timestamp("2026-12-01 03:00", tz=TZ), "workout"]
    assert table["workout"].sum() == 1
