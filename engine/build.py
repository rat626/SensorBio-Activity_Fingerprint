"""One command: data/hourly.csv -> the four contract files + validation chart.

    python -m engine.build                 # data/hourly.csv -> web/public/data
    python -m engine.build --hourly path/to/hourly.csv --out some/dir
"""
import argparse
import json
from collections import Counter

import pandas as pd

from . import config as C
from . import export
from .chart import hrv_by_state
from .statemap import build_map
from .alertness import add_alertness
from .table import add_body_clock, load_hourly, prepare_for_map, scaling_stats, split_history
from .validate import validate_dir


def build(table):
    """Hourly table -> (files dict, extras). No disk access."""
    own_people, thin_people = split_history(table)
    if not own_people:
        raise ValueError("Nobody has enough usable waking hours to build a map.")
    table, fits = add_body_clock(table, own_people)
    table = add_alertness(table, fits)
    prepared = prepare_for_map(table, own_people)
    nodes, edges = build_map(prepared)
    per_person_stats, group_stats = scaling_stats(prepared, sorted(set(table["person"])))

    hr_rest = table.groupby("person")["hr_rest"].first().to_dict()
    group_moderate = round(export.moderate_hr(float(pd.Series(hr_rest).median())), 1)
    map_data = export.map_json(nodes, edges, group_stats, [None] * 24, group_moderate)
    timeline = export.timeline_rows(table, map_data, per_person_stats)
    usual, group_usual = export.usual_states(timeline)
    map_data["group_usual_states"] = group_usual

    files = {
        "map.json": map_data,
        "people.json": export.people_json(timeline, usual, group_usual, set(thin_people), fits, hr_rest),
        "timeline.json": timeline,
        "now.json": export.now_json(timeline),
    }
    extras = {"table": table, "per_person_stats": per_person_stats, "thin": thin_people}
    return files, extras


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--hourly", default=str(C.DEFAULT_HOURLY))
    parser.add_argument("--out", default=str(C.DEFAULT_OUT))
    parser.add_argument("--chart", default=str(C.DEFAULT_CHART))
    parser.add_argument("--export-dir", default=None, help="raw export folder, for the beat-timing screen in signals.json")
    args = parser.parse_args(argv)

    files, extras = build(load_hourly(args.hourly))
    export.write_all(args.out, files)
    summary = hrv_by_state(extras["table"], files["timeline.json"], extras["per_person_stats"], args.chart)
    from . import signals
    signal_args = ["--hourly", args.hourly, "--timeline", f"{args.out}/timeline.json", "--out", f"{args.out}/signals.json"]
    signals.main(signal_args + (["--export-dir", args.export_dir] if args.export_dir else []))
    validate_dir(args.out)

    nodes = files["map.json"]["nodes"]
    print(f"Wrote map.json, people.json, timeline.json, now.json to {args.out}")
    print(f"Circles: {len(nodes)}, links: {len(files['map.json']['edges'])}")
    print("Circles by state:", dict(Counter(n["state"] for n in nodes)))
    print("People:", len(files["people.json"]), "| scaled by group:", extras["thin"] or "none")
    print("HRV by state:", json.dumps(summary))
    print(f"Chart: {args.chart}")
    print("Schema check passed.")


if __name__ == "__main__":
    main()
