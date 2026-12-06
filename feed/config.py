"""Settings for the feed.

Values come from the process environment first, then from a ``.env`` file in
the repo root (or the current directory). The ``.env`` file is only ever read
by this code at run time; it is git-ignored and must never be committed.

Settings:
    SENSORBIO_API_KEY   Organization API key (Dashboard > Developers).
    LIVE_PARTICIPANT    The band wearer: name as the dashboard shows it,
                        their email, or their user id.
    SENSORBIO_API_BASE  API host, default https://api.sensorbio.com.
    FEED_TIMEZONE       Local timezone for the table, default America/Chicago.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
DEFAULT_EXPORT_DIR = DATA_DIR / "export"
DEFAULT_OUTPUT = DATA_DIR / "hourly.csv"
DEFAULT_ALIASES = DATA_DIR / "aliases.csv"
DEFAULT_API_BASE = "https://api.sensorbio.com"
DEFAULT_TIMEZONE = "America/Chicago"


def parse_env_text(text: str) -> dict[str, str]:
    """Parse KEY=VALUE lines. Supports comments, ``export`` and quotes."""
    values: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()
        if key:
            values[key] = value
    return values


def load_env_file(paths=None) -> dict[str, str]:
    """Return values from the first ``.env`` file that exists."""
    candidates = paths or [Path.cwd() / ".env", REPO_ROOT / ".env"]
    for path in candidates:
        path = Path(path)
        if path.is_file():
            return parse_env_text(path.read_text(encoding="utf-8"))
    return {}


@dataclass(frozen=True)
class Settings:
    api_key: str | None
    live_participant: str | None
    api_base: str
    timezone: str

    def require_api_key(self) -> str:
        if not self.api_key:
            raise SystemExit(
                "SENSORBIO_API_KEY is not set. Put it in the environment or in "
                "a .env file at the repo root (never commit that file)."
            )
        return self.api_key

    def __repr__(self) -> str:  # never show the key
        key = "set" if self.api_key else "missing"
        return (
            f"Settings(api_key=<{key}>, live_participant={self.live_participant!r}, "
            f"api_base={self.api_base!r}, timezone={self.timezone!r})"
        )


def load_settings(environ=None, env_paths=None) -> Settings:
    environ = os.environ if environ is None else environ
    file_values = load_env_file(env_paths)

    def get(name, default=None):
        value = environ.get(name)
        if value is None or value == "":
            value = file_values.get(name)
        return value if value not in (None, "") else default

    return Settings(
        api_key=get("SENSORBIO_API_KEY"),
        live_participant=get("LIVE_PARTICIPANT"),
        api_base=get("SENSORBIO_API_BASE", DEFAULT_API_BASE).rstrip("/"),
        timezone=get("FEED_TIMEZONE", DEFAULT_TIMEZONE),
    )
