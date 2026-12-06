"""Live band support: the newest reading for one participant, and how fresh it is.

The wearer is chosen with the LIVE_PARTICIPANT setting: their name as the
dashboard shows it, their email, or their user id. Output only ever carries
the alias.
"""

from __future__ import annotations

import json
import statistics
import time

import pandas as pd

from .aliases import AliasTable
from .api_client import SensorBioClient
from .api_source import fetch_person, parse_biometrics, parse_last_upload, parse_users, to_ms
from .hourly import build_person_hourly
from .schema import COLUMNS, iso

LOOKBACK_HOURS = 24


class ParticipantNotFound(LookupError):
    pass


def resolve_participant(members: list[dict], query: str) -> dict:
    """Find one member by id, email or name (case-insensitive, must be unique)."""
    wanted = (query or "").strip().casefold()
    if not wanted:
        raise ParticipantNotFound("LIVE_PARTICIPANT is not set")
    for field in ("id", "email", "name"):
        exact = [m for m in members if (m.get(field) or "").strip().casefold() == wanted]
        if len(exact) == 1:
            return exact[0]
        if len(exact) > 1:
            raise ParticipantNotFound(
                f"{len(exact)} members share that {field}; set LIVE_PARTICIPANT to the email or user id instead"
            )
    partial = [m for m in members if wanted in (m.get("name") or "").casefold()]
    if len(partial) == 1:
        return partial[0]
    if len(partial) > 1:
        raise ParticipantNotFound(
            f"{len(partial)} members match that name; set LIVE_PARTICIPANT to the full name, email or user id"
        )
    raise ParticipantNotFound(
        "LIVE_PARTICIPANT does not match any member of the organization; "
        "check the spelling against the dashboard, and that the wearer joined the hackathon organization"
    )


def freshest_member(client: SensorBioClient, members: list[dict]):
    """The member whose device uploaded most recently, with that upload time."""
    best, best_upload = None, pd.NaT
    for member in members:
        upload = parse_last_upload(client.device_info(member["id"]))
        if not pd.isna(upload) and (pd.isna(best_upload) or upload > best_upload):
            best, best_upload = member, upload
    return best, best_upload


def _age_minutes(now, then):
    if then is None or pd.isna(then):
        return None
    return round((pd.Timestamp(now) - pd.Timestamp(then)).total_seconds() / 60, 1)


def _number(value, digits=1):
    if value is None or pd.isna(value):
        return None
    return round(float(value), digits)


def live_reading(client: SensorBioClient, user_id: str, alias: str, tz: str, now=None) -> dict:
    """Newest reading for one participant, shaped like a row of the hourly table.

    The row is the hour that holds the newest heart-rate reading, built from
    the last 24 hours with the same rules as the table. Extra keys:

        live                 always True
        reading_time         when the newest heart-rate reading was taken
        reading_age_minutes  how old that reading is now (None if no reading)
        rmssd_age_minutes    age of the reading the HRV value came from; HRV
                             is often missing, so the last known value is used
        last_upload_age_minutes  how long ago the band last synced
    """
    now = pd.Timestamp(now) if now is not None else pd.Timestamp.now(tz="UTC")
    start = now - pd.Timedelta(hours=LOOKBACK_HOURS)
    signals = fetch_person(client, user_id, start, now, tz)
    samples = signals["samples"]
    last_upload = parse_last_upload(client.device_info(user_id))

    row = {column: None for column in COLUMNS}
    row.update(
        alias=alias,
        live=True,
        reading_time=None,
        reading_age_minutes=None,
        rmssd_age_minutes=None,
        last_upload_age_minutes=_age_minutes(now, last_upload),
    )
    heart = samples.dropna(subset=["hr"]) if len(samples) else samples
    if not len(heart):
        row["timestamp"] = iso(now.tz_convert(tz).floor("h"))
        row["asleep"] = row["workout"] = False
        return row

    newest = heart["ts"].max()
    table = build_person_hourly(alias, tz=tz, **signals)
    hour = newest.tz_convert(tz).floor("h")
    current = table[table["timestamp"] == hour].iloc[0]
    steps = _number(current["steps"], 0)
    row.update(
        timestamp=iso(current["timestamp"]),
        hr=_number(current["hr"]),
        rmssd=_number(current["rmssd"]),
        steps=int(steps) if steps is not None else None,
        temp=_number(current["temp"], 2),
        asleep=bool(current["asleep"]),
        workout=bool(current["workout"]),
        sleep_onset=iso(current["sleep_onset"]) or None,
        wake_time=iso(current["wake_time"]) or None,
    )
    row["reading_time"] = iso(newest.tz_convert(tz))
    row["reading_age_minutes"] = _age_minutes(now, newest)

    with_hrv = samples.dropna(subset=["rmssd"])
    if len(with_hrv):
        latest_hrv = with_hrv.iloc[-1]
        if row["rmssd"] is None:
            row["rmssd"] = round(float(latest_hrv["rmssd"]), 1)
            row["rmssd_age_minutes"] = _age_minutes(now, latest_hrv["ts"])
        else:
            in_hour = with_hrv[with_hrv["ts"].dt.tz_convert(tz).dt.floor("h") == hour]
            row["rmssd_age_minutes"] = _age_minutes(now, in_hour["ts"].max() if len(in_hour) else latest_hrv["ts"])
    return row


def verdict(median_delay_minutes) -> str:
    if median_delay_minutes is None:
        return "no new readings arrived: treat the site as a labelled snapshot"
    if median_delay_minutes <= 10:
        return "live: readings reach the API within minutes"
    if median_delay_minutes <= 30:
        return "near-live: show the reading's age next to the Live dot"
    return "too slow for live: treat the site as a labelled snapshot"


def measure_latency(
    client: SensorBioClient,
    user_id: str,
    watch_minutes: float = 10,
    interval_seconds: float = 30,
    log=print,
    clock=None,
    sleep=time.sleep,
) -> dict:
    """Report how long a new reading takes to reach the API.

    First a snapshot: the age of the newest reading and of the last band
    upload. Then, for ``watch_minutes``, poll every ``interval_seconds`` and
    time each new reading from when it was taken to when the API first
    returned it (accurate to one polling interval).
    """
    clock = clock or (lambda: pd.Timestamp.now(tz="UTC"))
    started = clock()
    rows = parse_biometrics(client.biometrics(user_id, to_ms(started - pd.Timedelta(hours=LOOKBACK_HOURS))))
    newest = rows["ts"].max() if len(rows) else pd.NaT
    gaps = rows["ts"].diff().dt.total_seconds().dropna() / 60 if len(rows) > 1 else pd.Series(dtype=float)
    recent_gaps = gaps.tail(24)
    report = {
        "checked_at": iso(started),
        "newest_reading_age_minutes": _age_minutes(started, newest),
        "last_upload_age_minutes": _age_minutes(started, parse_last_upload(client.device_info(user_id))),
        "readings_last_24h": int(len(rows)),
        "typical_minutes_between_readings": round(float(recent_gaps.median()), 1) if len(recent_gaps) else None,
        "watched_minutes": 0.0,
        "new_readings_seen": 0,
        "arrival_delay_minutes": {"min": None, "median": None, "max": None},
    }
    log(f"Newest reading is {report['newest_reading_age_minutes']} min old; "
        f"band last uploaded {report['last_upload_age_minutes']} min ago.")

    delays: list[float] = []
    cursor = newest if not pd.isna(newest) else started - pd.Timedelta(minutes=1)
    deadline = started + pd.Timedelta(minutes=watch_minutes)
    try:
        while watch_minutes > 0 and clock() < deadline:
            sleep(interval_seconds)
            seen_at = clock()
            fresh = parse_biometrics(client.biometrics(user_id, to_ms(cursor)))
            fresh = fresh[fresh["ts"] > cursor] if len(fresh) else fresh
            for stamp in fresh["ts"] if len(fresh) else []:
                delay = (seen_at - stamp).total_seconds() / 60
                delays.append(delay)
                log(f"New reading taken {stamp.tz_convert('America/Chicago'):%H:%M:%S} arrived after {delay:.1f} min")
            if len(fresh):
                cursor = fresh["ts"].max()
    except KeyboardInterrupt:
        log("Stopped early; reporting what was seen so far.")
    finished = clock()
    report["watched_minutes"] = round((finished - started).total_seconds() / 60, 1)
    report["new_readings_seen"] = len(delays)
    if delays:
        report["arrival_delay_minutes"] = {
            "min": round(min(delays), 1),
            "median": round(statistics.median(delays), 1),
            "max": round(max(delays), 1),
        }
    basis = report["arrival_delay_minutes"]["median"]
    if basis is None and watch_minutes <= 0:
        basis = report["newest_reading_age_minutes"]
    report["verdict"] = verdict(basis)
    return report


def open_client(settings) -> SensorBioClient:
    return SensorBioClient(settings.require_api_key(), settings.api_base)


def pick_participant(client, settings, aliases: AliasTable, query=None, log=print):
    """Resolve the live participant; fall back to the freshest member if unset."""
    members = parse_users(client.users())
    query = query or settings.live_participant
    if query:
        member = resolve_participant(members, query)
        log("Live participant found in the organization.")
    else:
        member, upload = freshest_member(client, members)
        if member is None:
            raise ParticipantNotFound("no member of the organization has uploaded any data")
        log("LIVE_PARTICIPANT is not set, so using the member whose band synced most recently.")
    alias = aliases.get(member["id"])
    aliases.save()
    return member["id"], alias


def dumps(payload: dict) -> str:
    return json.dumps(payload, indent=2, default=str)
