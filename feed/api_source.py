"""Build the hourly table from the Sensor Bio REST API.

The parsers here are pure functions over API response bodies, so they are
tested against recorded sample responses without a key or a network.

Differences from the export, because of what the API offers:
  * heart rate and HRV come as ready-made readings every 5 to 10 minutes
    (no beat intervals), and HRV is 0 on many readings (treated as missing);
  * steps come as hourly totals, not per minute;
  * there is no skin temperature, so ``temp`` is blank.
"""

from __future__ import annotations

import datetime as dt

import pandas as pd

from .aliases import AliasTable
from .api_client import ApiError, SensorBioClient
from .hourly import build_person_hourly


def ms_to_ts(value):
    """Epoch milliseconds (or seconds, for older fields) -> UTC timestamp."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return pd.NaT
    if number <= 0:
        return pd.NaT
    if number < 1e11:  # seconds
        number *= 1000
    return pd.Timestamp(int(number), unit="ms", tz="UTC")


def to_ms(moment) -> int:
    return int(pd.Timestamp(moment).tz_convert("UTC").timestamp() * 1000)


def parse_users(members) -> list[dict]:
    """Keep the fields used to find a participant. Never written to disk."""
    out = []
    for member in members or []:
        if member.get("id"):
            out.append(
                {"id": str(member["id"]), "name": member.get("name") or "", "email": member.get("email") or ""}
            )
    return out


def parse_biometrics(rows) -> pd.DataFrame:
    """Biometric readings -> samples[ts, hr, rmssd]; zero means no value."""
    records = []
    for row in rows or []:
        ts = ms_to_ts(row.get("timestamp"))
        if pd.isna(ts):
            continue
        hr = _positive(row.get("bpm"))
        rmssd = _positive(row.get("hrv"))
        if hr is None and rmssd is None:
            continue
        records.append({"ts": ts, "hr": hr, "rmssd": rmssd})
    frame = pd.DataFrame(records, columns=["ts", "hr", "rmssd"])
    return frame.drop_duplicates("ts").sort_values("ts").reset_index(drop=True)


def parse_step_details(body, tz: str) -> pd.DataFrame:
    """Hourly step buckets -> steps[ts, steps].

    The ``time`` strings end in Z but hold the user's local wall-clock hour,
    so only the wall-clock part is used and it is read in ``tz``.
    """
    records = []
    for metric in (body or {}).get("metrics") or []:
        label = str(metric.get("name") or metric.get("type") or "").lower()
        if label != "steps":
            continue
        for point in metric.get("timeseries") or []:
            raw = point.get("time") or point.get("date")
            if not raw:
                continue
            try:
                wall = pd.Timestamp(raw).tz_localize(None)
                ts = wall.tz_localize(tz, ambiguous="NaT", nonexistent="NaT")
            except (ValueError, TypeError):
                continue
            if pd.isna(ts):
                continue
            records.append({"ts": ts.floor("h").tz_convert("UTC"), "steps": float(point.get("value") or 0)})
    return pd.DataFrame(records, columns=["ts", "steps"])


def fill_missing_hours(steps: pd.DataFrame, date: str, tz: str) -> pd.DataFrame:
    """Give every hour of a returned day a bucket; an hour the API left out is 0 steps.

    The current hour's bucket is often absent until the first steps of the
    hour sync. A day with no response at all stays empty (unknown, not zero).
    """
    if steps is None or steps.empty:
        return steps
    day = pd.Timestamp(date).tz_localize(tz)
    hours = pd.date_range(day, day + pd.Timedelta(days=1), freq="h", inclusive="left").tz_convert("UTC")
    totals = steps.groupby("ts")["steps"].sum().reindex(hours, fill_value=0.0)
    return pd.DataFrame({"ts": totals.index, "steps": totals.to_numpy()})


def parse_sleep(sessions) -> pd.DataFrame:
    """Sleep sessions -> sleeps[onset, wake, night_hrv]."""
    records = []
    for session in sessions or []:
        onset = ms_to_ts(session.get("sleep_onset") or session.get("start_timestamp"))
        wake = ms_to_ts(session.get("wakeup_time") or session.get("end_timestamp"))
        if pd.isna(onset) or pd.isna(wake) or wake <= onset:
            continue
        hrv = _positive((session.get("biometrics") or {}).get("hrv"))
        records.append({"onset": onset, "wake": wake, "night_hrv": hrv})
    return pd.DataFrame(records, columns=["onset", "wake", "night_hrv"])


def parse_activities(sessions) -> pd.DataFrame:
    """Recorded workout sessions -> workouts[start, end]."""
    records = []
    for session in sessions or []:
        starts, ends = [], []
        for part in session.get("activities") or []:
            start, end = ms_to_ts(part.get("start_time")), ms_to_ts(part.get("end_time"))
            if not pd.isna(start):
                starts.append(start)
                if pd.isna(end) and part.get("duration"):
                    end = start + pd.Timedelta(seconds=float(part["duration"]))
            if not pd.isna(end):
                ends.append(end)
        stamp = ms_to_ts(session.get("timestamp"))
        start = min(starts) if starts else stamp
        end = max(ends) if ends else start
        if pd.isna(start):
            continue
        records.append({"start": start, "end": end})
    return pd.DataFrame(records, columns=["start", "end"])


def parse_last_upload(devices):
    """Newest ``last_data_uploaded_at_ts`` across a user's devices, or NaT."""
    stamps = [ms_to_ts(device.get("last_data_uploaded_at_ts")) for device in devices or []]
    stamps = [stamp for stamp in stamps if not pd.isna(stamp)]
    return max(stamps) if stamps else pd.NaT


def _positive(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def local_dates(start, end, tz: str) -> list[str]:
    """Local calendar dates (YYYY-MM-DD) touched by [start, end]."""
    first = pd.Timestamp(start).tz_convert(tz).date()
    last = pd.Timestamp(end).tz_convert(tz).date()
    days = (last - first).days
    return [(first + dt.timedelta(days=offset)).isoformat() for offset in range(days + 1)]


def fetch_person(client: SensorBioClient, user_id: str, start, end, tz: str) -> dict:
    """Fetch one user's signals for [start, end] in the shape hourly.py wants."""
    since_ms, until_ms = to_ms(start), to_ms(end)
    samples = parse_biometrics(client.biometrics(user_id, since_ms, until_ms))
    steps, sleeps = [], []
    for date in local_dates(start, end, tz):
        steps.append(fill_missing_hours(parse_step_details(client.step_details(user_id, date), tz), date, tz))
        sleeps.append(parse_sleep(client.sleep(user_id, date)))
    try:
        workouts = parse_activities(client.activities(user_id, since_ms, until_ms))
    except ApiError:
        workouts = None
    steps = pd.concat(steps, ignore_index=True) if steps else None
    if steps is not None and len(steps):
        # A day's buckets include hours that have not happened yet.
        steps = steps[steps["ts"] < pd.Timestamp(end).tz_convert("UTC")]
    return {
        "samples": samples,
        "steps": steps,
        "sleeps": pd.concat(sleeps, ignore_index=True) if sleeps else None,
        "workouts": workouts,
    }


def build_from_api(
    client: SensorBioClient,
    aliases: AliasTable,
    tz: str,
    days: float = 7,
    now=None,
    log=print,
) -> pd.DataFrame:
    """Hourly table for every member who uploaded data in the last ``days``."""
    now = pd.Timestamp(now) if now is not None else pd.Timestamp.now(tz="UTC")
    start = now - pd.Timedelta(days=days)
    members = parse_users(client.users())
    active = []
    for member in members:
        try:
            last_upload = parse_last_upload(client.device_info(member["id"]))
        except ApiError:
            last_upload = pd.NaT
        if not pd.isna(last_upload) and last_upload >= start:
            active.append(member["id"])
    log(f"{len(members)} members, {len(active)} uploaded data in the last {days:g} days")
    aliases.assign_all(active)
    frames = []
    for user_id in sorted(active):
        alias = aliases.get(user_id)
        try:
            signals = fetch_person(client, user_id, start, now, tz)
        except ApiError as error:
            log(f"{alias}: skipped ({error.status})")
            continue
        table = build_person_hourly(alias, tz=tz, **signals)
        if len(table) and table["hr"].notna().any():
            frames.append(table)
            log(f"{alias}: {len(table)} hours, {int(table['hr'].notna().sum())} with heart rate")
        else:
            log(f"{alias}: no heart rate in range, left out")
    if not frames:
        return pd.DataFrame()
    return pd.concat(frames, ignore_index=True)
