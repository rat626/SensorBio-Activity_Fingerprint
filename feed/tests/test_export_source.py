import pandas as pd

from feed.__main__ import main
from feed.aliases import AliasTable
from feed.export_source import build_from_export, find_bbi_files, find_participant_dirs, read_sleep_file
from feed.schema import COLUMNS, to_output, validate

TZ = "America/Chicago"
SLEEP_HEADER = (
    "date,tz_offset_mins,start_time,end_time,sleep_onset_time,wakeup_time,total_time_in_bed_minutes,awake_minutes,"
    "light_sleep_minutes,deep_sleep_minutes,arousal_count,sleep_latency_minutes,sleep_score,recovery_score,"
    "sleep_efficiency(%),sleep_resting_heart_rate(bpm),sleep_avg_heart_rate(bpm),sleep_min_heart_rate(bpm),"
    "sleep_max_heart_rate(bpm),sleep_resting_hrv(rmssd_ms),sleep_avg_hrv(rmssd_ms),sleep_min_hrv(rmssd_ms),"
    "sleep_max_hrv(rmssd_ms),survey_sleep_quality_rating(%),survey_energy_feeling(%),survey_tags,sleep_stages,"
    "sleep_stages_with_timestamps,rem_sleep_minutes"
)


def sleep_row(date, onset, wake, hrv="52"):
    # The stage lists are unquoted and full of commas, exactly as in the real export.
    return (
        f"{date},-360,{onset},{wake},{onset},{wake},400,10,200,90,2,5,80,70,95,55,58,50,70,60,{hrv},30,90,--,--,[],"
        "[LIGHT_SLEEP,LIGHT_SLEEP,DEEP_SLEEP,REM_SLEEP],[{LIGHT_SLEEP,1},{DEEP_SLEEP,2}],100"
    )


def make_person(root, person_id, bbi_name=None):
    """Two days of invented data for one made-up participant."""
    base = root / "calculated_metrics" / "JID_test" / person_id
    (base / "activity").mkdir(parents=True)
    (base / "sleep").mkdir(parents=True)
    for day in ("20261201", "20261202"):
        lines = ["date,minute_of_day,steps,walking_distance_meters,total_step_calories,active_seconds"]
        for minute in range(1440):
            brisk = day == "20261201" and 15 * 60 <= minute < 15 * 60 + 30   # a 30 minute brisk walk at 3 PM
            steps = 115 if brisk else (8 if 9 * 60 <= minute < 22 * 60 and minute % 7 == 0 else 0)
            lines.append(f"{day},{minute},{steps},{steps * 0.7:.0f},0,{min(steps, 60)}")
        (base / "activity" / f"{day}.csv").write_text("\n".join(lines) + "\n")
    (base / "sleep" / "20261201.csv").write_text(
        SLEEP_HEADER + "\n" + sleep_row("20261201", "2026-12-01T00:30:00-06:00", "2026-12-01T07:10:00-06:00") + "\n"
    )
    (base / "sleep" / "20261202.csv").write_text(
        SLEEP_HEADER + "\n"
        + sleep_row("20261202", "2026-12-02T01:00:00-06:00", "2026-12-02T08:00:00-06:00", hrv="48") + "\n"
        + sleep_row("20261202", "2026-12-02T14:00:00-06:00", "2026-12-02T14:50:00-06:00", hrv="--") + "\n"
    )
    (root / "bbi_and_temp").mkdir(exist_ok=True)
    rows = ["user_id,date,ts(ns),bbiVal,temperature_degC"]
    start = pd.Timestamp("2026-12-01 00:00", tz=TZ)
    for hour in range(48):
        hour_start = start + pd.Timedelta(hours=hour)
        for minute in range(0, 60, 1):
            stamp = hour_start + pd.Timedelta(minutes=minute)
            rows.append(f"{person_id},20261201,{stamp.value},,{31.5 if hour % 24 != 20 else 23.0}")
        beat = hour_start + pd.Timedelta(minutes=5)
        for index in range(80):
            ibi = 1000 + (40 if index % 2 else 0) if hour % 24 < 8 else 800 + (30 if index % 2 else 0)
            beat += pd.Timedelta(milliseconds=ibi)
            rows.append(f"{person_id},20261201,{beat.value},{ibi},")
    (root / "bbi_and_temp" / (bbi_name or f"{person_id}.csv")).write_text("\n".join(rows) + "\n")


def test_sleep_file_with_unquoted_stage_lists(tmp_path):
    make_person(tmp_path, "id-one")
    sleeps = read_sleep_file(tmp_path / "calculated_metrics" / "JID_test" / "id-one" / "sleep" / "20261202.csv")
    assert len(sleeps) == 2
    assert sleeps.loc[0, "onset"] == pd.Timestamp("2026-12-02T07:00:00Z")
    assert sleeps.loc[0, "night_hrv"] == 48 and pd.isna(sleeps.loc[1, "night_hrv"])


def test_finds_people_and_browser_renamed_bbi_files(tmp_path):
    make_person(tmp_path, "id-one", bbi_name="id-one (1).csv")
    assert list(find_participant_dirs(tmp_path)) == ["id-one"]
    assert list(find_bbi_files(tmp_path)) == ["id-one"]


def test_build_from_export_end_to_end(tmp_path):
    for person in ("id-b", "id-a"):
        make_person(tmp_path, person)
    aliases = AliasTable(tmp_path / "aliases.csv")
    table = to_output(build_from_export(tmp_path, aliases, TZ, log=lambda _: None))
    assert validate(table, min_people=2) == []
    assert sorted(table["alias"].unique()) == ["A", "B"]
    assert aliases.get("id-a") == "A"
    assert "id-a" not in table.to_csv()          # real ids never reach the table
    person = table[table["alias"] == "A"].set_index("timestamp")
    assert len(person) == 48
    assert person.loc["2026-12-01T03:00:00-06:00", "asleep"] and not person.loc["2026-12-01T12:00:00-06:00", "asleep"]
    assert person.loc["2026-12-01T03:00:00-06:00", "hr"] == 58.8        # 60000 / 1020
    assert person.loc["2026-12-01T03:00:00-06:00", "rmssd"] == 40.0
    assert person.loc["2026-12-01T15:00:00-06:00", "workout"]
    assert person["workout"].sum() == 1
    assert person.loc["2026-12-01T15:00:00-06:00", "steps"] == 30 * 115 + 5 * 8
    assert person.loc["2026-12-01T12:00:00-06:00", "wake_time"] == "2026-12-01T07:10:00-06:00"
    assert person.loc["2026-12-02T14:00:00-06:00", "asleep"]            # nap
    assert person.loc["2026-12-02T16:00:00-06:00", "wake_time"] == "2026-12-02T08:00:00-06:00"
    # 8 PM: band off the wrist (cold, no brisk movement needed) -> physiology blank
    assert pd.isna(person.loc["2026-12-01T20:00:00-06:00", "temp"]) or person.loc["2026-12-01T20:00:00-06:00", "temp"] == 23.0


def test_one_command_builds_and_checks(tmp_path, capsys):
    for index in range(6):
        make_person(tmp_path / "export", f"id-{index}")
    output = tmp_path / "out" / "hourly.csv"
    code = main(["build", "--source", "export", "--export-dir", str(tmp_path / "export"), "--output", str(output),
                 "--aliases", str(tmp_path / "out" / "aliases.csv")])
    assert code == 0
    written = pd.read_csv(output)
    assert list(written.columns) == COLUMNS and written["alias"].nunique() == 6
    assert main(["check", "--output", str(output)]) == 0
    assert "6 participants" in capsys.readouterr().out


def test_build_fails_clearly_with_fewer_than_six_people(tmp_path, capsys):
    make_person(tmp_path / "export", "id-0")
    code = main(["build", "--export-dir", str(tmp_path / "export"), "--output", str(tmp_path / "hourly.csv"),
                 "--aliases", str(tmp_path / "aliases.csv")])
    assert code == 1 and "need 6" in capsys.readouterr().err
