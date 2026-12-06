"""Read the Drive export (downloaded to a local folder) into the hourly table.

Expected layout, the same as the shared Drive folder:

    <export_dir>/calculated_metrics/<any JID folder>/<participant_id>/
        activity/YYYYMMDD.csv   per-minute steps
        sleep/YYYYMMDD.csv      one row per sleep session (main sleep, naps)
        daily_scores/...        not used
    <export_dir>/bbi_and_temp/<participant_id>.csv   beat intervals + skin temp

The export folder holds real participant ids, so it stays under ``data/``
(git-ignored). Only aliases reach the output table.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from .aliases import AliasTable
from .hourly import build_person_hourly

SLEEP_FIELDS = ("sleep_onset_time", "wakeup_time", "sleep_avg_hrv(rmssd_ms)", "sleep_resting_hrv(rmssd_ms)")


def find_participant_dirs(export_dir) -> dict[str, Path]:
    """Map participant id -> folder holding its activity/ and sleep/ folders."""
    export_dir = Path(export_dir)
    found: dict[str, Path] = {}
    for sub in sorted(export_dir.rglob("*")):
        if sub.is_dir() and ((sub / "activity").is_dir() or (sub / "sleep").is_dir()):
            found[sub.name] = sub
    return found


def find_bbi_files(export_dir) -> dict[str, Path]:
    """Map participant id -> beat-interval file. 'id (1).csv' style names are accepted."""
    found: dict[str, Path] = {}
    for folder in sorted(Path(export_dir).rglob("bbi_and_temp")):
        for path in sorted(folder.glob("*.csv")):
            participant_id = path.stem.split(" (")[0].strip()
            found.setdefault(participant_id, path)
    return found


def read_bbi_and_temp(path) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Split the combined file into beats[ts, ibi_ms] and temps[ts, temp_c]."""
    frame = pd.read_csv(path)
    if "ts(ns)" not in frame.columns:
        raise ValueError(f"{Path(path).name}: missing ts(ns) column")
    ts = pd.to_datetime(pd.to_numeric(frame["ts(ns)"], errors="coerce"), unit="ns", utc=True)
    beats = pd.DataFrame({"ts": ts, "ibi_ms": pd.to_numeric(frame.get("bbiVal"), errors="coerce")})
    beats = beats.dropna().reset_index(drop=True)
    if "temperature_degC" in frame.columns:
        temps = pd.DataFrame({"ts": ts, "temp_c": pd.to_numeric(frame["temperature_degC"], errors="coerce")})
        temps = temps.dropna().reset_index(drop=True)
    else:
        temps = pd.DataFrame(columns=["ts", "temp_c"])
    return beats, temps


def read_activity_file(path, tz: str) -> pd.DataFrame:
    """Per-minute steps from one day's activity file -> steps[ts, steps]."""
    path = Path(path)
    if path.stat().st_size == 0:
        return pd.DataFrame(columns=["ts", "steps"])
    frame = pd.read_csv(path)
    if not {"date", "minute_of_day", "steps"}.issubset(frame.columns):
        return pd.DataFrame(columns=["ts", "steps"])
    day = pd.to_datetime(frame["date"].astype("Int64").astype(str), format="%Y%m%d", errors="coerce")
    local = day + pd.to_timedelta(pd.to_numeric(frame["minute_of_day"], errors="coerce"), unit="m")
    ts = local.dt.tz_localize(tz, ambiguous="NaT", nonexistent="NaT")
    out = pd.DataFrame({"ts": ts, "steps": pd.to_numeric(frame["steps"], errors="coerce")})
    return out.dropna(subset=["ts"]).reset_index(drop=True)


def read_sleep_file(path) -> pd.DataFrame:
    """Sleep sessions from one file -> sleeps[onset, wake, night_hrv].

    The stage lists near the end of each row contain unquoted commas, so rows
    are split by hand and only the leading named fields are used.
    """
    path = Path(path)
    rows = []
    if path.stat().st_size == 0:
        return pd.DataFrame(columns=["onset", "wake", "night_hrv"])
    with path.open(encoding="utf-8") as handle:
        header = handle.readline().rstrip("\n").split(",")
        position = {name: index for index, name in enumerate(header)}
        if "sleep_onset_time" not in position or "wakeup_time" not in position:
            raise ValueError(f"{path.name}: missing sleep_onset_time / wakeup_time")
        for line in handle:
            values = line.rstrip("\n").split(",")
            if len(values) <= max(position["sleep_onset_time"], position["wakeup_time"]):
                continue
            onset = _parse_time(values[position["sleep_onset_time"]])
            wake = _parse_time(values[position["wakeup_time"]])
            if pd.isna(onset) or pd.isna(wake) or wake <= onset:
                continue
            hrv = float("nan")
            hrv_field = next((name for name in SLEEP_FIELDS[2:] if name in position), None)
            if hrv_field and position[hrv_field] < len(values):
                hrv = pd.to_numeric(values[position[hrv_field]], errors="coerce")
            rows.append({"onset": onset, "wake": wake, "night_hrv": hrv})
    return pd.DataFrame(rows, columns=["onset", "wake", "night_hrv"])


def _parse_time(value):
    if value is None or value.strip() in ("", "--"):
        return pd.NaT
    try:
        stamp = pd.Timestamp(value)
    except (ValueError, TypeError):
        return pd.NaT
    if stamp.tzinfo is None:
        return pd.NaT
    return stamp.tz_convert("UTC")


def load_person(participant_dir, bbi_path, tz: str) -> dict:
    """Read every raw signal for one participant."""
    beats = temps = None
    if bbi_path is not None:
        beats, temps = read_bbi_and_temp(bbi_path)
    steps, sleeps = [], []
    if participant_dir is not None:
        for path in sorted((Path(participant_dir) / "activity").glob("*.csv")):
            steps.append(read_activity_file(path, tz))
        for path in sorted((Path(participant_dir) / "sleep").glob("*.csv")):
            sleeps.append(read_sleep_file(path))
    return {
        "beats": beats,
        "temps": temps,
        "steps": pd.concat(steps, ignore_index=True) if steps else None,
        "sleeps": pd.concat(sleeps, ignore_index=True) if sleeps else None,
    }


def build_from_export(export_dir, aliases: AliasTable, tz: str, log=print) -> pd.DataFrame:
    export_dir = Path(export_dir)
    if not export_dir.is_dir():
        raise SystemExit(
            f"Export folder not found: {export_dir}\n"
            "Download the Drive folder there first (see feed/README.md)."
        )
    people = find_participant_dirs(export_dir)
    bbi = find_bbi_files(export_dir)
    ids = sorted(set(people) | set(bbi))
    if not ids:
        raise SystemExit(f"No participant folders or bbi_and_temp files under {export_dir}")
    aliases.assign_all(ids)
    frames = []
    for participant_id in ids:
        alias = aliases.get(participant_id)
        signals = load_person(people.get(participant_id), bbi.get(participant_id), tz)
        table = build_person_hourly(alias, tz=tz, **signals)
        log(f"{alias}: {len(table)} hours, {int(table['hr'].notna().sum()) if len(table) else 0} with heart rate")
        if len(table):
            frames.append(table)
    if not frames:
        return pd.DataFrame()
    return pd.concat(frames, ignore_index=True)
