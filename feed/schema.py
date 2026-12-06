"""The hourly table's shape, shared by both sources.

One row per participant per local hour:

    alias        "A", "B", ... (the site shows "Participant A"); never a real name or id
    timestamp    start of the hour, ISO 8601 in Central time
    hr           mean heart rate that hour, bpm (blank if not worn)
    rmssd        heart rate variability that hour, ms (blank if too few beats)
    steps        steps counted that hour (blank if no step data)
    temp         mean skin temperature that hour, deg C (blank from the API)
    asleep       True if at least half the hour was inside a sleep session
    workout      True if the hour contains a workout (recorded or detected)
    sleep_onset  onset of the latest main sleep that began before the hour ended
    wake_time    wake-up time of that same sleep
"""

from __future__ import annotations

import pandas as pd

COLUMNS = [
    "alias",
    "timestamp",
    "hr",
    "rmssd",
    "steps",
    "temp",
    "asleep",
    "workout",
    "sleep_onset",
    "wake_time",
]
EXTRA_COLUMNS = ["n_pairs", "worn_fraction", "sleep_hours", "night_hrv"]
NUMERIC = ["hr", "rmssd", "steps", "temp"]
BOOLEAN = ["asleep", "workout"]
TIMES = ["timestamp", "sleep_onset", "wake_time"]


def iso(ts) -> str:
    """Format a tz-aware timestamp as ISO 8601 with offset; blank for missing."""
    if ts is None or pd.isna(ts):
        return ""
    return pd.Timestamp(ts).isoformat(timespec="seconds")


def to_output(frame: pd.DataFrame, extras: bool = False) -> pd.DataFrame:
    """Order, round and stringify a built table for writing to CSV."""
    columns = COLUMNS + (EXTRA_COLUMNS if extras else [])
    out = frame.copy()
    for column in columns:
        if column not in out.columns:
            out[column] = pd.NA
    out = out[columns].sort_values(["alias", "timestamp"]).reset_index(drop=True)
    for column in TIMES:
        out[column] = out[column].map(iso)
    out["hr"] = pd.to_numeric(out["hr"], errors="coerce").round(1)
    out["rmssd"] = pd.to_numeric(out["rmssd"], errors="coerce").round(1)
    out["temp"] = pd.to_numeric(out["temp"], errors="coerce").round(2)
    out["steps"] = pd.to_numeric(out["steps"], errors="coerce").round().astype("Int64")
    for column in BOOLEAN:
        out[column] = out[column].fillna(False).astype(bool)
    return out


def validate(frame: pd.DataFrame, min_people: int = 1) -> list[str]:
    """Return a list of problems with an output-shaped table (empty = valid)."""
    problems = []
    missing = [c for c in COLUMNS if c not in frame.columns]
    if missing:
        return [f"missing columns: {', '.join(missing)}"]
    if list(frame.columns[: len(COLUMNS)]) != COLUMNS:
        problems.append("columns are not in contract order")
    if frame.empty:
        return problems + ["table is empty"]
    if frame.duplicated(["alias", "timestamp"]).any():
        problems.append("duplicate alias/timestamp rows")
    if not frame["alias"].astype(str).str.fullmatch(r"[A-Z]{1,2}").all():
        problems.append("alias values must be letters like 'A' (the contract's alias pattern)")
    stamps = pd.to_datetime(frame["timestamp"], errors="coerce", utc=True)
    if stamps.isna().any():
        problems.append("unparseable timestamps")
    elif ((stamps.dt.minute != 0) | (stamps.dt.second != 0)).any():
        problems.append("timestamps are not on the hour")
    if not frame["timestamp"].astype(str).str.contains(r"[+-]\d\d:\d\d$").all():
        problems.append("timestamps must carry a UTC offset")
    for column, low, high in (("hr", 25, 230), ("rmssd", 0, 400), ("steps", 0, 20000), ("temp", 15, 45)):
        values = pd.to_numeric(frame[column], errors="coerce").dropna()
        if ((values < low) | (values > high)).any():
            problems.append(f"{column} outside {low}..{high}")
    for column in BOOLEAN:
        if not frame[column].astype(str).isin(["True", "False"]).all():
            problems.append(f"{column} must be True/False")
    people = frame["alias"].nunique()
    if people < min_people:
        problems.append(f"only {people} participants, need {min_people}")
    return problems
