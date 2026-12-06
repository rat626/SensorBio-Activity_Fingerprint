import pandas as pd

from feed.aliases import AliasTable, alias_label
from feed.config import load_settings, parse_env_text
from feed.schema import COLUMNS, to_output, validate


def test_parse_env_text_handles_quotes_comments_and_export():
    text = """
    # comment
    SENSORBIO_API_KEY="abc 123"
    export LIVE_PARTICIPANT='Test Wearer'
    FEED_TIMEZONE=America/Chicago # inline
    not a setting
    """
    values = parse_env_text(text)
    assert values == {
        "SENSORBIO_API_KEY": "abc 123",
        "LIVE_PARTICIPANT": "Test Wearer",
        "FEED_TIMEZONE": "America/Chicago",
    }


def test_environment_wins_over_env_file_and_key_is_never_shown(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text("SENSORBIO_API_KEY=from-file\nLIVE_PARTICIPANT=File Person\n")
    settings = load_settings(environ={"SENSORBIO_API_KEY": "from-env"}, env_paths=[env_file])
    assert settings.api_key == "from-env"
    assert settings.live_participant == "File Person"
    assert settings.api_base == "https://api.sensorbio.com"
    assert "from-env" not in repr(settings) and "from-env" not in str(settings)


def test_missing_key_gives_clear_exit(tmp_path):
    settings = load_settings(environ={}, env_paths=[tmp_path / "none.env"])
    assert settings.api_key is None
    try:
        settings.require_api_key()
    except SystemExit as stop:
        assert "SENSORBIO_API_KEY" in str(stop)
    else:
        raise AssertionError("expected SystemExit")


def test_alias_labels():
    assert [alias_label(i) for i in (0, 1, 25, 26, 27)] == [
        "A", "B", "Z", "AA", "AB",
    ]


def test_aliases_are_stable_and_hold_ids_only(tmp_path):
    path = tmp_path / "aliases.csv"
    table = AliasTable(path)
    table.assign_all(["zeta", "alpha"])
    assert table.get("alpha") == "A" and table.get("zeta") == "B"
    table.save()
    again = AliasTable(path)
    assert again.get("zeta") == "B"
    assert again.get("aaa-new") == "C"  # new ids never reshuffle old ones
    assert path.read_text().splitlines()[0] == "participant_id,alias"


def _row(**overrides):
    row = dict(alias="A", timestamp=pd.Timestamp("2026-12-01 10:00", tz="America/Chicago"), hr=70.04,
               rmssd=50.26, steps=120.0, temp=31.234, asleep=False, workout=False,
               sleep_onset=pd.Timestamp("2026-12-01 01:00", tz="America/Chicago"),
               wake_time=pd.Timestamp("2026-12-01 08:00", tz="America/Chicago"))
    row.update(overrides)
    return row


def test_to_output_shapes_and_validates():
    out = to_output(pd.DataFrame([_row(), _row(timestamp=pd.Timestamp("2026-12-01 11:00", tz="America/Chicago"), hr=None, steps=None, wake_time=pd.NaT)]))
    assert list(out.columns) == COLUMNS
    assert out.loc[0, "timestamp"] == "2026-12-01T10:00:00-06:00"
    assert out.loc[0, "hr"] == 70.0 and out.loc[0, "steps"] == 120
    assert out.loc[1, "wake_time"] == "" and pd.isna(out.loc[1, "hr"]) and pd.isna(out.loc[1, "steps"])
    assert validate(out) == []
    assert validate(out, min_people=6) == ["only 1 participants, need 6"]


def test_validate_catches_bad_tables():
    out = to_output(pd.DataFrame([_row(alias="Jane Doe", hr=400), _row(alias="Jane Doe", hr=400)]))
    problems = " | ".join(validate(out))
    assert "duplicate" in problems and "alias" in problems and "hr outside" in problems
    assert validate(out.drop(columns=["temp"])) == ["missing columns: temp"]
