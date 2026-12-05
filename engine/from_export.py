"""Temporary adapter: raw Drive export -> data/hourly.csv in the feed/ shape.

feed/ (Thread 1) owns this table. Until its version is on main, this builds the
same columns from the export with Tarun's loader, so the engine is not blocked.

    python -m engine.from_export /path/to/JID_folder [--out data/hourly.csv]

The JID folder holds one folder per participant (activity/, sleep/), with
bbi_and_temp/ beside or above it, exactly as loader.py expects. Output and the
alias table are written under data/, which is never committed.
"""
import argparse
import contextlib
import io
import string
from pathlib import Path

import pandas as pd

from . import config as C
from .reuse import mapper  # noqa: F401  (puts the repo root on sys.path)

import loader  # noqa: E402  (Tarun's loader.py)


def load_aliases(path, ids):
    """Reuse an existing alias table (feed/ owns it) or create one."""
    path = Path(path)
    known = {}
    if path.exists():
        table = pd.read_csv(path, dtype=str)
        id_column = next(c for c in table.columns if c != "alias")
        known = dict(zip(table[id_column], table["alias"]))
    letters = [a for a in string.ascii_uppercase if a not in set(known.values())]
    for participant in sorted(ids):
        if participant not in known:
            known[participant] = letters.pop(0)
    path.parent.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({"participant_id": list(known), "alias": list(known.values())}).to_csv(path, index=False)
    return known


def build_hourly(jid_dir):
    jid_dir = Path(jid_dir)
    with contextlib.redirect_stdout(io.StringIO()):
        hourly = loader.load_all_participants(jid_dir)
    hourly["timestamp"] = pd.to_datetime(hourly["timestamp"], utc=True).dt.tz_convert(C.TIMEZONE)

    frames = []
    for person, rows in hourly.groupby("person"):
        rows = rows.sort_values("timestamp")
        sleeps = loader.load_sleep_intervals(jid_dir / person)
        if sleeps.empty:
            rows["sleep_onset"], rows["wake_time"] = pd.NaT, pd.NaT
        else:
            sleeps = sleeps.sort_values("wakeup_time").rename(
                columns={"sleep_onset_time": "sleep_onset", "wakeup_time": "wake_time"}
            )
            rows = pd.merge_asof(
                rows, sleeps, left_on="timestamp", right_on="wake_time", direction="backward"
            )
        frames.append(rows)
    hourly = pd.concat(frames, ignore_index=True)
    hourly["workout"] = (hourly["steps"] >= C.WORKOUT_STEPS_PER_HOUR) | (
        (hourly["hr"] >= C.WORKOUT_HR) & ~hourly["asleep"]
    )
    return hourly


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("jid_dir")
    parser.add_argument("--out", default=str(C.DEFAULT_HOURLY))
    parser.add_argument("--aliases", default=str(C.REPO_ROOT / "data" / "aliases.csv"))
    args = parser.parse_args(argv)

    hourly = build_hourly(args.jid_dir)
    aliases = load_aliases(args.aliases, hourly["person"].unique())
    hourly["alias"] = hourly["person"].map(aliases)
    columns = ["alias", "timestamp", "hr", "rmssd", "steps", "temp", "asleep",
               "workout", "sleep_onset", "wake_time"]
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    hourly[columns].sort_values(["alias", "timestamp"]).to_csv(out, index=False)
    print(f"Wrote {len(hourly)} hourly rows for {hourly['alias'].nunique()} people to {out}")


if __name__ == "__main__":
    main()
