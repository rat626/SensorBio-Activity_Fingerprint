import httpx
import pandas as pd
import pytest

from feed.aliases import AliasTable
from feed.api_client import ApiError, SensorBioClient
from feed.api_source import (
    build_from_api, local_dates, ms_to_ts, parse_activities, parse_biometrics, parse_last_upload, parse_sleep,
    parse_step_details, parse_users, fill_missing_hours,
)
from feed.live import ParticipantNotFound, live_reading, measure_latency, resolve_participant, verdict
from feed.schema import COLUMNS, to_output, validate

from .conftest import LIVE_ID, NOW, TZ, fixture


# -- parsers over the sample responses -------------------------------------
def test_parse_users_and_last_upload():
    members = parse_users(fixture("users")["users"])
    assert [m["id"] for m in members] == [LIVE_ID, "user-idle-002", "user-other-003"]
    assert parse_last_upload(fixture("device_info_live")["devices"]) == NOW - pd.Timedelta(minutes=2)
    assert pd.isna(parse_last_upload(fixture("device_info_idle")["devices"]))


def test_parse_biometrics_treats_zero_hrv_as_missing():
    rows = fixture("biometrics_page1")["data"]
    samples = parse_biometrics(rows)
    assert len(samples) == len(rows) and samples["ts"].is_monotonic_increasing
    assert samples["hr"].notna().all()
    zero_rows = sum(1 for row in rows if row["hrv"] == 0)
    assert zero_rows > 0 and samples["rmssd"].isna().sum() == zero_rows
    assert samples["ts"].iloc[0] == pd.Timestamp(rows[0]["timestamp"], unit="ms", tz="UTC")


def test_parse_step_details_reads_z_times_as_local_hours():
    steps = parse_step_details(fixture("step_details_today"), TZ)
    assert len(steps) == 24                                     # only the Steps metric, not Distance
    nine = steps[steps["ts"] == pd.Timestamp("2026-12-05 09:00", tz=TZ)]
    assert nine["steps"].item() == 3100
    assert parse_step_details(None, TZ).empty


def test_parse_sleep_and_activities():
    sleeps = parse_sleep(fixture("sleep_today")["data"])
    assert sleeps.loc[0, "onset"] == NOW - pd.Timedelta(hours=10, minutes=45)
    assert sleeps.loc[0, "wake"] == NOW - pd.Timedelta(hours=4, minutes=30)
    assert sleeps.loc[0, "night_hrv"] == 61
    workouts = parse_activities(fixture("activities")["data"])
    assert workouts.loc[0, "start"] == NOW - pd.Timedelta(hours=3)
    assert workouts.loc[0, "end"] == NOW - pd.Timedelta(hours=3) + pd.Timedelta(minutes=32)
    assert parse_sleep([]).empty and parse_activities(None).empty


def test_seconds_and_milliseconds_timestamps():
    assert ms_to_ts(1796493600000) == ms_to_ts(1796493600) == NOW
    assert pd.isna(ms_to_ts(0)) and pd.isna(ms_to_ts(None))


def test_local_dates_cover_the_range_in_central_time():
    assert local_dates(NOW - pd.Timedelta(hours=24), NOW, TZ) == ["2026-12-04", "2026-12-05"]
    late = pd.Timestamp("2026-12-06T04:30:00Z")                 # still Dec 5 in Central
    assert local_dates(late, late, TZ) == ["2026-12-05"]


# -- client -----------------------------------------------------------------
def test_client_sends_api_key_header_and_follows_the_cursor(client, api):
    since = int((NOW - pd.Timedelta(hours=24)).timestamp() * 1000)
    rows = client.biometrics(LIVE_ID, since, limit=20)
    assert len(rows) == 37
    calls = [r for r in api.requests if r.url.path == "/v1/biometrics"]
    assert len(calls) == 2 and all(r.headers["authorization"] == "APIKey test-key" for r in calls)
    assert calls[1].url.params["last-timestamp"] == str(rows[19]["timestamp"])


def test_client_treats_204_as_no_data_and_raises_on_403(client):
    assert client.biometrics("user-idle-002", 0) == []
    assert client.sleep("user-idle-002", "2026-12-05") == []
    assert client.step_details("user-idle-002", "2026-12-05") is None
    with pytest.raises(ApiError) as error:
        client.sleep("user-outside-999", "2026-12-05")
    assert error.value.status == 403 and "not a member" in str(error.value)


def test_client_rejected_key_message_does_not_leak_the_key(api):
    with SensorBioClient("wrong-key", transport=httpx.MockTransport(api)) as bad:
        with pytest.raises(ApiError) as error:
            bad.users()
    assert error.value.status == 401 and "wrong-key" not in str(error.value)


def test_client_retries_on_server_errors():
    calls = []

    def flaky(request):
        calls.append(request)
        return httpx.Response(503) if len(calls) < 3 else httpx.Response(200, json=fixture("users"))

    with SensorBioClient("test-key", transport=httpx.MockTransport(flaky), sleep=lambda _: None) as client:
        assert len(client.users()) == 3
    assert len(calls) == 3


# -- table from the API -----------------------------------------------------
def test_build_from_api_gives_the_same_table_shape(client, tmp_path):
    aliases = AliasTable(tmp_path / "aliases.csv")
    table = to_output(build_from_api(client, aliases, TZ, days=1, now=NOW, log=lambda _: None))
    assert list(table.columns) == COLUMNS and validate(table) == []
    assert table["alias"].unique().tolist() == ["A"]       # only the member with fresh data
    rows = table.set_index("timestamp")
    assert rows.index[-1] == "2026-12-05T11:00:00-06:00"               # no rows for hours that have not happened
    assert rows["temp"].isna().all()                                   # the API has no skin temperature
    assert rows.loc["2026-12-05T06:00:00-06:00", "asleep"] and not rows.loc["2026-12-05T10:00:00-06:00", "asleep"]
    assert rows.loc["2026-12-05T09:00:00-06:00", "workout"]            # recorded run, 3100 steps, high heart rate
    assert rows.loc["2026-12-05T09:00:00-06:00", "steps"] == 3100
    assert rows.loc["2026-12-05T09:00:00-06:00", "hr"] > 130
    assert rows.loc["2026-12-05T10:00:00-06:00", "wake_time"] == "2026-12-05T07:30:00-06:00"
    assert LIVE_ID not in table.to_csv() and "Test Wearer" not in table.to_csv()


# -- live participant -------------------------------------------------------
def test_resolve_participant_by_name_email_or_id():
    members = parse_users(fixture("users")["users"])
    assert resolve_participant(members, "test wearer")["id"] == LIVE_ID
    assert resolve_participant(members, " WEARER@example.com ")["id"] == LIVE_ID
    assert resolve_participant(members, LIVE_ID)["id"] == LIVE_ID
    assert resolve_participant(members, "wearer")["id"] == LIVE_ID      # unique partial name
    with pytest.raises(ParticipantNotFound, match="match that name"):
        resolve_participant(members, "Test")
    with pytest.raises(ParticipantNotFound, match="does not match"):
        resolve_participant(members, "Nobody Here")
    with pytest.raises(ParticipantNotFound, match="not set"):
        resolve_participant(members, "")


def test_live_reading_is_a_table_row_with_its_age(client):
    reading = live_reading(client, LIVE_ID, "A", TZ, now=NOW)
    assert set(COLUMNS) <= set(reading)
    assert reading["alias"] == "A" and reading["live"] is True
    assert reading["timestamp"] == "2026-12-05T11:00:00-06:00"
    assert reading["reading_time"] == "2026-12-05T11:55:00-06:00"
    assert reading["reading_age_minutes"] == 5.0
    assert reading["last_upload_age_minutes"] == 2.0
    assert 60 <= reading["hr"] <= 70 and reading["rmssd"] > 0
    assert reading["steps"] == 410 and reading["temp"] is None
    assert reading["asleep"] is False and reading["workout"] is False
    assert reading["wake_time"] == "2026-12-05T07:30:00-06:00"
    assert LIVE_ID not in str(reading) and "Wearer" not in str(reading)


def test_live_reading_uses_last_known_hrv_when_the_hour_has_none(client, api):
    late = NOW + pd.Timedelta(minutes=65)
    api.extra_biometrics = [
        {"timestamp": int((NOW + pd.Timedelta(minutes=m)).timestamp() * 1000), "bpm": 80, "hrv": 0, "state": "resting"}
        for m in (5, 15, 25, 35, 45, 55, 62)
    ]
    reading = live_reading(client, LIVE_ID, "A", TZ, now=late)
    assert reading["timestamp"] == "2026-12-05T13:00:00-06:00" and reading["hr"] == 80.0
    assert reading["reading_age_minutes"] == 3.0
    assert reading["rmssd"] is not None and reading["rmssd_age_minutes"] > 60


def test_live_reading_for_someone_with_no_data(client):
    reading = live_reading(client, "user-idle-002", "B", TZ, now=NOW)
    assert reading["reading_age_minutes"] is None and reading["hr"] is None
    assert reading["timestamp"] == "2026-12-05T12:00:00-06:00"


# -- latency check ----------------------------------------------------------
def test_latency_check_times_new_readings(client, api):
    clock = {"now": NOW}

    def sleep(seconds):
        clock["now"] += pd.Timedelta(seconds=seconds)
        if clock["now"] == NOW + pd.Timedelta(minutes=5):
            # a reading taken at +1 min shows up in the API at +5 min
            api.extra_biometrics.append(
                {"timestamp": int((NOW + pd.Timedelta(minutes=1)).timestamp() * 1000), "bpm": 70, "hrv": 40}
            )

    messages = []
    report = measure_latency(client, LIVE_ID, watch_minutes=8, interval_seconds=30, log=messages.append,
                             clock=lambda: clock["now"], sleep=sleep)
    assert report["newest_reading_age_minutes"] == 5.0 and report["last_upload_age_minutes"] == 2.0
    assert report["readings_last_24h"] == 37 and report["typical_minutes_between_readings"] == 10.0
    assert report["new_readings_seen"] == 1
    assert report["arrival_delay_minutes"] == {"min": 4.0, "median": 4.0, "max": 4.0}
    assert report["watched_minutes"] == 8.0 and report["verdict"].startswith("live")


def test_latency_snapshot_only_and_verdicts(client):
    report = measure_latency(client, LIVE_ID, watch_minutes=0, log=lambda _: None, clock=lambda: NOW)
    assert report["new_readings_seen"] == 0 and report["verdict"].startswith("live")
    assert verdict(20).startswith("near-live") and verdict(90).startswith("too slow") and "snapshot" in verdict(None)


def test_missing_step_bucket_counts_as_zero_but_a_missing_day_stays_unknown():
    body = fixture("step_details_today")
    for metric in body["metrics"]:
        metric["timeseries"] = [p for p in metric["timeseries"] if "T11:" not in p["time"]]
    steps = fill_missing_hours(parse_step_details(body, TZ), "2026-12-05", TZ)
    assert len(steps) == 24
    assert steps[steps["ts"] == pd.Timestamp("2026-12-05 11:00", tz=TZ)]["steps"].item() == 0
    assert steps[steps["ts"] == pd.Timestamp("2026-12-05 09:00", tz=TZ)]["steps"].item() == 3100
    assert fill_missing_hours(parse_step_details(None, TZ), "2026-12-05", TZ).empty
