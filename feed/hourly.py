"""Turn one participant's raw signals into rows of the hourly table.

Both sources (the export and the REST API) first reduce their data to the same
small set of inputs, then call :func:`build_person_hourly`:

    beats     DataFrame[ts, ibi_ms]   beat-to-beat intervals
    samples   DataFrame[ts, hr, rmssd] ready-made HR / HRV readings
    temps     DataFrame[ts, temp_c]   skin temperature readings
    steps     DataFrame[ts, steps]    per-minute step counts
    sleeps    DataFrame[onset, wake]  sleep sessions (main sleep and naps)
    workouts  DataFrame[start, end]   recorded workout sessions

Every ``ts`` is a timezone-aware timestamp. Any input may be None or empty.

The beat cleaning, the 20-pair minimum and the skin-temperature wear filter
follow the rules in ``sensorbio-mapper/get_hourly_metrics.py`` so the table
matches the numbers the existing pipeline produced.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

# Beat cleaning (same thresholds as the existing pipeline)
IBI_MIN_MS, IBI_MAX_MS = 300, 2000
MAX_JUMP = 0.20
MIN_PAIRS = 20               # clean successive pairs needed for rmssd
MIN_BEATS = 20               # valid beats needed for hr
# Wear filter
WORN_TEMP_C = 28.0
MIN_WORN_FRACTION = 0.75
MOVING_STEPS = 100           # steps in an hour that prove the band was on a moving wrist
# Sleep
ASLEEP_MIN_MINUTES = 30
MAIN_SLEEP_MIN_MINUTES = 90
# Workout detection
WORKOUT_CADENCE = 100         # steps in a minute that count as brisk movement
WORKOUT_MIN_MINUTES = 20      # brisk or exertion minutes needed in an hour
WORKOUT_HOURLY_STEPS = 2500   # same idea when steps only come in hourly totals
WORKOUT_HR_MARGIN = 35        # bpm above the person's median awake heart rate
WORKOUT_HR_FLOOR = 115        # never call a reading "exertion" below this
RECORDED_WORKOUT_MIN_MINUTES = 5


def _empty(columns):
    return pd.DataFrame({c: pd.Series(dtype="float64") for c in columns})


def _has(frame) -> bool:
    return frame is not None and len(frame) > 0


def _local(series: pd.Series, tz: str) -> pd.Series:
    series = pd.to_datetime(series, utc=True)
    return series.dt.as_unit("ns").dt.tz_convert(tz)


def clean_beats(beats: pd.DataFrame) -> pd.DataFrame:
    """Flag valid beats and clean successive pairs."""
    frame = beats.sort_values("ts").reset_index(drop=True).copy()
    ibi = pd.to_numeric(frame["ibi_ms"], errors="coerce")
    gap_ms = frame["ts"].diff().dt.total_seconds() * 1000
    consecutive = (gap_ms - ibi).abs() < 0.2 * ibi
    in_range = ibi.between(IBI_MIN_MS, IBI_MAX_MS)
    change = ibi.diff().abs() / ibi.shift()
    no_jump = ~(consecutive & (change > MAX_JUMP))
    frame["ibi_ms"] = ibi
    frame["valid"] = in_range & no_jump
    frame["clean_pair"] = frame["valid"] & frame["valid"].shift(fill_value=False) & consecutive
    frame["delta"] = ibi.diff()
    return frame


def hourly_hr_rmssd(beats: pd.DataFrame, tz: str) -> pd.DataFrame:
    """Hourly hr (bpm), rmssd (ms), valid beat and clean pair counts."""
    if not _has(beats):
        return _empty(["hr", "rmssd", "n_pairs", "n_beats"])
    frame = clean_beats(beats)
    frame["hour"] = _local(frame["ts"], tz).dt.floor("h")
    valid = frame[frame["valid"]]
    by_hour = valid.groupby("hour")["ibi_ms"]
    hr = 60000.0 / by_hour.mean()
    pairs = frame[frame["clean_pair"]]
    squared = (pairs["delta"] ** 2).groupby(pairs["hour"])
    out = pd.DataFrame(
        {"hr": hr, "rmssd": np.sqrt(squared.mean()), "n_pairs": squared.size(), "n_beats": by_hour.size()}
    )
    out["n_pairs"] = out["n_pairs"].fillna(0)
    out["n_beats"] = out["n_beats"].fillna(0)
    out.loc[out["n_beats"] < MIN_BEATS, "hr"] = np.nan
    out.loc[out["n_pairs"] < MIN_PAIRS, "rmssd"] = np.nan
    return out.dropna(subset=["hr"])


def hourly_samples(samples: pd.DataFrame, tz: str) -> pd.DataFrame:
    """Hourly means of ready-made HR / HRV readings; zeros mean 'no value'."""
    if not _has(samples):
        return _empty(["hr", "rmssd"])
    frame = samples.copy()
    frame["hour"] = _local(frame["ts"], tz).dt.floor("h")
    for column in ("hr", "rmssd"):
        if column not in frame.columns:
            frame[column] = np.nan
        frame[column] = pd.to_numeric(frame[column], errors="coerce")
        frame.loc[frame[column] <= 0, column] = np.nan
    return frame.groupby("hour")[["hr", "rmssd"]].mean()


def hourly_temp(temps: pd.DataFrame, tz: str) -> pd.DataFrame:
    """Hourly worn fraction, mean temperature of worn readings and of all readings."""
    if not _has(temps):
        return _empty(["temp", "temp_all", "worn_fraction"])
    frame = temps.copy()
    frame["hour"] = _local(frame["ts"], tz).dt.floor("h")
    frame["temp_c"] = pd.to_numeric(frame["temp_c"], errors="coerce")
    frame = frame.dropna(subset=["temp_c"])
    frame["worn"] = frame["temp_c"] > WORN_TEMP_C
    worn_fraction = frame.groupby("hour")["worn"].mean()
    temp = frame[frame["worn"]].groupby("hour")["temp_c"].mean()
    temp_all = frame.groupby("hour")["temp_c"].mean()
    return pd.DataFrame({"temp": temp, "temp_all": temp_all, "worn_fraction": worn_fraction})


def hourly_steps(steps: pd.DataFrame, tz: str) -> pd.Series:
    if not _has(steps):
        return pd.Series(dtype="float64", name="steps")
    frame = steps.copy()
    frame["hour"] = _local(frame["ts"], tz).dt.floor("h")
    frame["steps"] = pd.to_numeric(frame["steps"], errors="coerce")
    return frame.groupby("hour")["steps"].sum(min_count=1)


def _minutes_overlap(hours: pd.DatetimeIndex, start, end) -> np.ndarray:
    """Minutes of [start, end) falling inside each hour of ``hours``."""
    hour_start = hours.as_unit("ns")
    hour_end = hour_start + pd.Timedelta(hours=1)
    lo = np.maximum(hour_start.asi8, pd.Timestamp(start).tz_convert("UTC").as_unit("ns").value)
    hi = np.minimum(hour_end.asi8, pd.Timestamp(end).tz_convert("UTC").as_unit("ns").value)
    return np.clip(hi - lo, 0, None) / 60e9


def sleep_columns(hours: pd.DatetimeIndex, sleeps: pd.DataFrame, tz: str) -> pd.DataFrame:
    """asleep flag plus the governing sleep_onset / wake_time for each hour."""
    out = pd.DataFrame(index=hours)
    out["asleep"] = False
    out["sleep_onset"] = pd.Series(pd.NaT, index=hours, dtype=f"datetime64[ns, {tz}]")
    out["wake_time"] = pd.Series(pd.NaT, index=hours, dtype=f"datetime64[ns, {tz}]")
    out["sleep_hours"] = np.nan
    out["night_hrv"] = np.nan
    if not _has(sleeps):
        return out
    frame = sleeps.copy()
    frame["onset"] = _local(frame["onset"], tz)
    frame["wake"] = _local(frame["wake"], tz)
    frame = frame.dropna(subset=["onset", "wake"])
    frame = frame[frame["wake"] > frame["onset"]].sort_values("onset").drop_duplicates(["onset", "wake"])
    if frame.empty:
        return out
    hours_utc = hours.tz_convert("UTC")
    asleep_minutes = np.zeros(len(hours))
    for row in frame.itertuples(index=False):
        asleep_minutes += _minutes_overlap(hours_utc, row.onset, row.wake)
    out["asleep"] = asleep_minutes >= ASLEEP_MIN_MINUTES

    duration = (frame["wake"] - frame["onset"]).dt.total_seconds() / 60
    main = frame[duration >= MAIN_SLEEP_MIN_MINUTES]
    if main.empty:
        main = frame
    main = main.reset_index(drop=True)
    hour_ends = pd.DataFrame({"hour_end": hours + pd.Timedelta(hours=1), "hour": hours})
    merged = pd.merge_asof(
        hour_ends.sort_values("hour_end"),
        main.sort_values("onset"),
        left_on="hour_end",
        right_on="onset",
        direction="backward",
        allow_exact_matches=False,
    ).set_index("hour")
    out["sleep_onset"] = merged["onset"]
    out["wake_time"] = merged["wake"]
    out["sleep_hours"] = (merged["wake"] - merged["onset"]).dt.total_seconds() / 3600
    if "night_hrv" in merged.columns:
        out["night_hrv"] = pd.to_numeric(merged["night_hrv"], errors="coerce")
    return out


def detect_workout_hours(hours, beats, samples, steps, asleep, tz) -> pd.Series:
    """Flag hours of sustained brisk movement or raised heart rate.

    Steps: WORKOUT_MIN_MINUTES minutes at WORKOUT_CADENCE or more (per-minute
    data), or WORKOUT_HOURLY_STEPS in the hour (hourly totals).
    Heart rate: WORKOUT_MIN_MINUTES minutes well above this person's usual
    awake level (beat data), or most of an hour's readings (sparse readings).
    Sleeping hours are never flagged.
    """
    flags = pd.Series(False, index=hours)

    if _has(steps):
        frame = steps.copy()
        frame["ts"] = _local(frame["ts"], tz)
        frame["steps"] = pd.to_numeric(frame["steps"], errors="coerce")
        frame = frame.dropna(subset=["ts"]).sort_values("ts")
        gaps = frame["ts"].diff().dt.total_seconds().dropna()
        per_minute = len(gaps) > 0 and gaps.median() <= 90
        if per_minute:
            brisk = frame["steps"].groupby(frame["ts"].dt.floor("min")).sum() >= WORKOUT_CADENCE
            counts = brisk.groupby(brisk.index.floor("h")).sum()
            flags |= counts.reindex(hours).fillna(0) >= WORKOUT_MIN_MINUTES
        else:
            totals = frame["steps"].groupby(frame["ts"].dt.floor("h")).sum()
            flags |= totals.reindex(hours).fillna(0) >= WORKOUT_HOURLY_STEPS

    asleep_by_hour = asleep.to_dict()

    def exertion(readings: pd.Series) -> pd.Series:
        awake = ~pd.Series(readings.index.floor("h").map(asleep_by_hour), index=readings.index).fillna(False).astype(bool)
        baseline = readings[awake].median() if awake.any() else readings.median()
        return readings >= max(WORKOUT_HR_FLOOR, baseline + WORKOUT_HR_MARGIN)

    if _has(beats):
        frame = clean_beats(beats)
        frame = frame[frame["valid"]]
        grouped = frame.groupby(_local(frame["ts"], tz).dt.floor("min"))["ibi_ms"]
        minute_hr = (60000.0 / grouped.mean())[grouped.size() >= MIN_BEATS]
        if len(minute_hr):
            hot = exertion(minute_hr)
            counts = hot.groupby(hot.index.floor("h")).sum()
            flags |= counts.reindex(hours).fillna(0) >= WORKOUT_MIN_MINUTES
    elif _has(samples) and "hr" in samples.columns:
        readings = pd.Series(
            pd.to_numeric(samples["hr"], errors="coerce").to_numpy(), index=pd.DatetimeIndex(_local(samples["ts"], tz))
        ).dropna()
        readings = readings[readings > 0]
        if len(readings):
            hot = exertion(readings)
            by_hour = hot.groupby(hot.index.floor("h"))
            mostly_hot = (by_hour.sum() >= 2) & (by_hour.mean() >= 0.5)
            flags |= mostly_hot.reindex(hours).fillna(False).astype(bool)

    return flags.astype(bool) & ~asleep.astype(bool)


def recorded_workout_hours(hours: pd.DatetimeIndex, workouts: pd.DataFrame) -> pd.Series:
    flags = pd.Series(False, index=hours)
    if not _has(workouts):
        return flags
    hours_utc = hours.tz_convert("UTC")
    minutes = np.zeros(len(hours))
    for row in workouts.dropna(subset=["start", "end"]).itertuples(index=False):
        start, end = pd.Timestamp(row.start), pd.Timestamp(row.end)
        if end <= start:
            end = start + pd.Timedelta(minutes=RECORDED_WORKOUT_MIN_MINUTES)
        minutes += _minutes_overlap(hours_utc, start, end)
    return pd.Series(minutes >= RECORDED_WORKOUT_MIN_MINUTES, index=hours)


def build_person_hourly(
    alias: str,
    *,
    beats=None,
    samples=None,
    temps=None,
    steps=None,
    sleeps=None,
    workouts=None,
    tz: str = "America/Chicago",
    end=None,
) -> pd.DataFrame:
    """One participant's rows of the hourly table, with no gaps between hours."""
    physiology = hourly_hr_rmssd(beats, tz)
    sampled = hourly_samples(samples, tz)
    temperature = hourly_temp(temps, tz)
    step_totals = hourly_steps(steps, tz)

    stamps = [idx for idx in (physiology.index, sampled.index, temperature.index, step_totals.index) if len(idx)]
    if not stamps:
        return pd.DataFrame(columns=["alias", "timestamp"])
    first = min(idx.min() for idx in stamps)
    last = max(idx.max() for idx in stamps)
    if end is not None:
        last = max(last, pd.Timestamp(end).tz_convert(tz).floor("h"))
    hours = pd.date_range(first, last, freq="h", name="timestamp").as_unit("ns")

    table = pd.DataFrame(index=hours)
    table["hr"] = physiology["hr"].reindex(hours)
    table["rmssd"] = physiology["rmssd"].reindex(hours)
    table["n_pairs"] = physiology["n_pairs"].reindex(hours)
    if len(sampled):
        table["hr"] = table["hr"].fillna(sampled["hr"].reindex(hours))
        table["rmssd"] = table["rmssd"].fillna(sampled["rmssd"].reindex(hours))

    table["steps"] = step_totals.reindex(hours)

    table["temp"] = temperature["temp"].reindex(hours) if len(temperature) else np.nan
    table["worn_fraction"] = temperature["worn_fraction"].reindex(hours) if len(temperature) else np.nan
    if len(temperature):
        # With temperature data, an hour only counts when the band was on the
        # wrist: warm skin for most of the hour, or a cold wrist that is
        # clearly moving (outdoor walks in December read below the cutoff).
        warm = table["worn_fraction"] >= MIN_WORN_FRACTION
        moving = table["steps"].fillna(0) >= MOVING_STEPS
        cold_but_moving = moving & ~warm
        table.loc[cold_but_moving, "temp"] = temperature["temp_all"].reindex(hours)[cold_but_moving]
        table.loc[~(warm | moving), ["hr", "rmssd", "temp"]] = np.nan

    sleep = sleep_columns(hours, sleeps, tz)
    for column in ("asleep", "sleep_onset", "wake_time", "sleep_hours", "night_hrv"):
        table[column] = sleep[column]

    detected = detect_workout_hours(hours, beats, samples, steps, table["asleep"], tz)
    # A whole hour averaging far above this person's usual awake heart rate
    # is also a workout, even when the beat data is too sparse per minute.
    awake_hr = table.loc[~table["asleep"], "hr"].dropna()
    if len(awake_hr) >= 6:
        hot_hour = table["hr"] >= max(WORKOUT_HR_FLOOR, awake_hr.median() + WORKOUT_HR_MARGIN)
        detected = detected | (hot_hour.fillna(False) & ~table["asleep"])
    recorded = recorded_workout_hours(hours, workouts)
    table["workout"] = (detected | recorded).astype(bool)

    table = table.reset_index()
    table.insert(0, "alias", alias)
    return table
