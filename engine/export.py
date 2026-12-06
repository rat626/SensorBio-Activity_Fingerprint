"""Turn the labelled map and the hourly table into the four contract files."""
import json
import math
from collections import Counter
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

from . import config as C
from .alertness import fatigue_risk
from .labels import sleep_only_state
from .place import place
from .table import moderate_hr


def iso(timestamp):
    """ISO 8601 in Central time with the offset written as -06:00."""
    return pd.Timestamp(timestamp).tz_convert(C.TIMEZONE).isoformat(timespec="seconds")


def _num(value, digits=1):
    if value is None or (isinstance(value, float) and math.isnan(value)) or pd.isna(value):
        return None
    value = round(float(value), digits)
    return int(value) if digits == 0 else value


def map_json(nodes, edges, group_stats, group_usual, hr_moderate=None):
    return {
        "generated_at": datetime.now(ZoneInfo(C.TIMEZONE)).isoformat(timespec="seconds"),
        "labelling": "rules",
        "states": C.STATES,
        "scaling": {
            "features": list(C.FEATURES),
            "mean": {f: round(group_stats["mean"][f], 4) for f in C.FEATURES},
            "std": {f: round(group_stats["std"][f], 4) for f in C.FEATURES},
        },
        # Same numbers under the name the /api/now route reads.
        "placement": {
            "features": list(C.FEATURES),
            "mean": {f: round(group_stats["mean"][f], 4) for f in C.FEATURES},
            "std": {f: round(group_stats["std"][f], 4) for f in C.FEATURES},
        },
        # Heart rate (bpm) at 40% of reserve for someone with no history. A
        # reading at or above it goes on the nearest Active circle.
        "hr_moderate": hr_moderate,
        "nodes": [
            {
                "id": n["id"],
                "state": n["state"],
                "x": n["x"],
                "y": n["y"],
                "size": n["size"],
                "means": {
                    "hr": _num(n["means"]["hr"]),
                    "rmssd": _num(n["means"]["rmssd"]),
                    "steps": _num(n["means"]["steps"], 0),
                    "temp": _num(n["means"]["temp"]),
                    "hours_awake": _num(n["means"]["hours_awake"]),
                },
                "center": {f: round(n["center"][f], 4) for f in C.FEATURES},
                "labelled_by": n["labelled_by"],
                "n_people": n["n_people"],
                "body_clock": round(n["body_clock"], 2),
                "clock_cos": round(n["clock_cos"], 3),
                "kss": _num(n["kss"], 2),
                "alertness": _num(n["alertness"], 2),
            }
            for n in nodes
        ],
        "edges": [list(edge) for edge in edges],
        "group_usual_states": group_usual,
    }


def timeline_rows(table, map_data, per_person_stats):
    """One row per person per hour that has data. Asleep hours carry state
    "asleep" and node null. Waking hours with no heart rate are left out
    (band not worn)."""
    timeline = {}
    for person, rows in table.groupby("person", sort=True):
        out = []
        for row in rows.itertuples(index=False):
            base = {
                "t": iso(row.timestamp),
                "node": None,
                "state": None,
                "hr": _num(row.hr),
                "rmssd": _num(row.rmssd),
                "steps": _num(row.steps, 0),
                "temp": _num(row.temp),
                "workout": bool(row.workout),
                "sleep_only_state": sleep_only_state(
                    bool(row.asleep), row.hours_awake, row.sleep_hours
                ),
            }
            # The reading's own numbers behind the Fatigued rule, so a screen can show
            # them beside the state (the state itself belongs to the circle).
            base.update({"hours_awake": None, "sleep_hours": None, "effective_awake": None})
            if not row.asleep:
                base["hours_awake"] = _num(row.hours_awake)
                base["sleep_hours"] = _num(row.sleep_hours)
                base["effective_awake"] = _num(row.effective_awake)
            base.update({"fatigue_risk": None, "alertness": None, "kss": None,
                         "kss_personal": None, "body_clock": None, "clock_cos": None})
            if row.asleep:
                base["state"] = C.ASLEEP
            else:
                base["body_clock"] = _num(row.body_clock, 2)
                if base["body_clock"] is not None:
                    base["body_clock"] = round(base["body_clock"] % 24, 2)
                base["clock_cos"] = _num(row.clock_cos, 3)
                if row.kss == row.kss:
                    base["alertness"] = _num(row.alertness, 2)
                    base["kss"] = _num(row.kss, 2)
                    base["kss_personal"] = _num(row.kss_personal, 2)
                    base["fatigue_risk"] = _num(fatigue_risk(base["kss"]), 3)
                reading = {f: getattr(row, f) for f in C.FEATURES}
                # An hour at moderate heart-rate intensity is Active even with few
                # steps, so it goes on the nearest Active circle.
                only = ["active"] if row.active_by_hr else None
                placed = place(reading, map_data, per_person_stats.get(person), only)
                if placed["node"] is None:
                    continue
                base["node"], base["state"] = placed["node"], placed["state"]
            out.append(base)
        if out:
            timeline[person] = out
    return timeline


def _usual(states_by_hour):
    """Most common state for each hour of the day; None where never seen."""
    usual = []
    for hour in range(24):
        counts = Counter(states_by_hour.get(hour, []))
        if not counts:
            usual.append(None)
            continue
        top = max(counts.values())
        # deterministic tie-break: prefer the more cautious state
        order = ["fatigued", "recovering", "active", "rested", C.ASLEEP]
        usual.append(next(s for s in order if counts.get(s) == top))
    return usual


def usual_states(timeline):
    per_person, pooled = {}, {}
    for person, rows in timeline.items():
        by_hour = {}
        for row in rows:
            hour = int(row["t"][11:13])
            by_hour.setdefault(hour, []).append(row["state"])
            pooled.setdefault(hour, []).append(row["state"])
        per_person[person] = _usual(by_hour)
    return per_person, _usual(pooled)


def people_json(timeline, usual, group_usual, thin_people, fits, hr_rest):
    people = []
    for person in sorted(timeline):
        days = sorted({row["t"][:10] for row in timeline[person]})
        own = usual[person]
        if person in thin_people:  # too little history: borrow the group's pattern
            own = [o if o is not None else g for o, g in zip(own, group_usual)]
        people.append(
            {
                "alias": person,
                "label": f"Participant {person}",
                "days": days,
                "usual_states": own,
                "scaled_by": "group" if person in thin_people else "own",
                "hr_rest": round(hr_rest[person], 1),
                "hr_moderate": round(moderate_hr(hr_rest[person]), 1),
                "circadian": {
                    "phi": round(float(fits.loc[person, "phi"]), 2),
                    "baseline": round(float(fits.loc[person, "baseline"]), 1),
                    "amp": round(float(fits.loc[person, "amp"]), 1),
                    "d": round(float(fits.loc[person, "d"]), 5),
                    "source": "group" if person in thin_people else "own",
                },
            }
        )
    return people


def now_json(timeline):
    latest = max(rows[-1]["t"] for rows in timeline.values())
    today = latest[:10]
    as_of = pd.Timestamp(latest)
    people = []
    for person in sorted(timeline):
        last = timeline[person][-1]
        age = int((as_of - pd.Timestamp(last["t"])).total_seconds() // 60)
        people.append(
            {
                "alias": person,
                "node": last["node"],
                "state": last["state"],
                "hours_fatigued_today": sum(
                    1 for r in timeline[person] if r["t"][:10] == today and r["state"] == "fatigued"
                ),
                "t": last["t"],
                "reading_age_minutes": age,
                "hours_awake": last.get("hours_awake"),
                "sleep_hours": last.get("sleep_hours"),
                "effective_awake": last.get("effective_awake"),
                "kss": last.get("kss"),
            }
        )
    return {"as_of": latest, "people": people}


def write_all(out_dir, files):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, payload in files.items():
        (out_dir / name).write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
