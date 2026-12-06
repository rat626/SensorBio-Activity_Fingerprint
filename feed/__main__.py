"""Command line for the feed.

    python -m feed build --source export      build data/hourly.csv from the Drive export
    python -m feed build --source api         build it from the REST API
    python -m feed check                      validate data/hourly.csv
    python -m feed live                       newest reading for LIVE_PARTICIPANT, as JSON
    python -m feed latency                    how long a new reading takes to reach the API
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd

from . import config
from .aliases import AliasTable
from .schema import to_output, validate


def _summary(table: pd.DataFrame) -> str:
    stamps = pd.to_datetime(table["timestamp"], utc=True)
    lines = [
        f"{table['alias'].nunique()} participants, {len(table)} hourly rows, "
        f"{stamps.min().tz_convert(config.DEFAULT_TIMEZONE):%b %d %H:%M} to "
        f"{stamps.max().tz_convert(config.DEFAULT_TIMEZONE):%b %d %H:%M} Central"
    ]
    grouped = table.groupby("alias")
    for alias, rows in grouped:
        lines.append(
            f"  {alias}: {len(rows)} hours, hr {int(rows['hr'].notna().sum())}, rmssd {int(rows['rmssd'].notna().sum())}, "
            f"asleep {int(rows['asleep'].astype(str).eq('True').sum())}, workout {int(rows['workout'].astype(str).eq('True').sum())}"
        )
    return "\n".join(lines)


def cmd_build(args, settings) -> int:
    aliases = AliasTable(args.aliases)
    if args.source == "export":
        from .export_source import build_from_export

        table = build_from_export(args.export_dir, aliases, settings.timezone)
    else:
        from .api_source import build_from_api
        from .live import open_client

        with open_client(settings) as client:
            table = build_from_api(client, aliases, settings.timezone, days=args.days)
    if table.empty:
        print("No data found; nothing written.", file=sys.stderr)
        return 1
    out = to_output(table, extras=args.extras)
    problems = validate(out, min_people=args.min_people)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    out.to_csv(output, index=False)
    aliases.save()
    print(_summary(out))
    print(f"Wrote {output}")
    if problems:
        print("Problems: " + "; ".join(problems), file=sys.stderr)
        return 1
    return 0


def cmd_check(args, settings) -> int:
    table = pd.read_csv(args.output, dtype={"timestamp": str, "sleep_onset": str, "wake_time": str})
    problems = validate(table, min_people=args.min_people)
    print(_summary(table))
    if problems:
        print("Problems: " + "; ".join(problems), file=sys.stderr)
        return 1
    print("Table is valid.")
    return 0


def cmd_live(args, settings) -> int:
    from .live import dumps, live_reading, open_client, pick_participant

    aliases = AliasTable(args.aliases)
    with open_client(settings) as client:
        user_id, alias = pick_participant(client, settings, aliases, args.participant, log=_err)
        reading = live_reading(client, user_id, alias, settings.timezone)
    print(dumps(reading))
    return 0 if reading["reading_age_minutes"] is not None else 1


def cmd_latency(args, settings) -> int:
    from .live import dumps, measure_latency, open_client, pick_participant

    aliases = AliasTable(args.aliases)
    with open_client(settings) as client:
        user_id, alias = pick_participant(client, settings, aliases, args.participant, log=print)
        print(f"Checking {alias}. Watching for new readings for {args.watch:g} min (Ctrl-C to stop early).")
        report = measure_latency(client, user_id, watch_minutes=args.watch, interval_seconds=args.interval)
    report = {"alias": alias, **report}
    print(dumps(report))
    print("Verdict: " + report["verdict"])
    if args.report:
        path = Path(args.report)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(dumps(report) + "\n", encoding="utf-8")
        print(f"Wrote {path}")
    return 0


def _err(message: str) -> None:
    print(message, file=sys.stderr)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m feed", description="Fatigue Map data feed")
    sub = parser.add_subparsers(dest="command", required=True)

    def common(p):
        p.add_argument("--aliases", default=str(config.DEFAULT_ALIASES), help="alias table (git-ignored)")

    build = sub.add_parser("build", help="build the hourly table")
    build.add_argument("--source", choices=["export", "api"], default="export")
    build.add_argument("--export-dir", default=str(config.DEFAULT_EXPORT_DIR), help="downloaded Drive export")
    build.add_argument("--output", default=str(config.DEFAULT_OUTPUT))
    build.add_argument("--days", type=float, default=7, help="API source: how many days back to fetch")
    build.add_argument("--min-people", type=int, default=6)
    build.add_argument("--extras", action="store_true", help="also write n_pairs, worn_fraction, sleep_hours, night_hrv")
    common(build)
    build.set_defaults(func=cmd_build)

    check = sub.add_parser("check", help="validate an hourly table")
    check.add_argument("--output", default=str(config.DEFAULT_OUTPUT))
    check.add_argument("--min-people", type=int, default=6)
    check.set_defaults(func=cmd_check)

    live = sub.add_parser("live", help="newest reading for the live participant")
    live.add_argument("--participant", help="overrides LIVE_PARTICIPANT")
    common(live)
    live.set_defaults(func=cmd_live)

    latency = sub.add_parser("latency", help="how long a new reading takes to reach the API")
    latency.add_argument("--participant", help="overrides LIVE_PARTICIPANT")
    latency.add_argument("--watch", type=float, default=10, help="minutes to watch for new readings (0 = snapshot only)")
    latency.add_argument("--interval", type=float, default=30, help="seconds between polls")
    latency.add_argument("--report", default=str(config.DATA_DIR / "latency_report.json"))
    common(latency)
    latency.set_defaults(func=cmd_latency)

    args = parser.parse_args(argv)
    settings = config.load_settings()
    try:
        return args.func(args, settings)
    except KeyboardInterrupt:
        print("Stopped.", file=sys.stderr)
        return 130
    except Exception as error:  # show a clean message, never a key or a name
        from .api_client import ApiError
        from .live import ParticipantNotFound

        if isinstance(error, (ApiError, ParticipantNotFound)):
            print(f"Error: {error}", file=sys.stderr)
            return 2
        raise


if __name__ == "__main__":
    raise SystemExit(main())
