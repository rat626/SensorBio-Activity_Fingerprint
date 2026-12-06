"""Schema and privacy check for the four contract files.

    python -m engine.validate [web/public/data]
"""
import json
import re
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

from . import config as C

SCHEMA_DIR = Path(__file__).resolve().parent / "schemas"
FILES = ["map.json", "people.json", "timeline.json", "now.json"]

# Anything that looks like a Sensor Bio ID, a UUID or an email must never ship.
LEAKS = [
    re.compile(r"[A-Za-z0-9_-]{22}"),
    re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"),
    re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+"),
]


# Cards are "worth checking" signals. Text a person reads must never name a
# condition as a finding. (Rule evidence lines may name what a study measured.)
DIAGNOSIS_WORDS = [
    "atrial fibrillation", "afib", "arrhythmia", "tachycardia", "bradycardia", "apnea", "apnoea",
    "covid", "infection", "you have", "diagnos", "heart attack", "disease",
]


class ContractError(ValueError):
    pass


def _schema_errors(name, payload):
    schema = json.loads((SCHEMA_DIR / name.replace(".json", ".schema.json")).read_text())
    validator = Draft202012Validator(schema)
    return [
        f"{name}: {'/'.join(str(p) for p in error.absolute_path) or '(root)'}: {error.message}"
        for error in sorted(validator.iter_errors(payload), key=lambda e: list(e.absolute_path))
    ]


def check(files):
    """files: {"map.json": obj, ...}. Returns a list of problems (empty = pass)."""
    problems = []
    for name in FILES:
        if name not in files:
            problems.append(f"{name}: missing")
            continue
        problems += _schema_errors(name, files[name])[:20]
        text = json.dumps(files[name])
        for pattern in LEAKS:
            found = pattern.search(text)
            if found:
                problems.append(f"{name}: looks like an identity, not an alias: {found.group(0)[:6]}…")
    if problems:
        return problems

    node_state = {n["id"]: n["state"] for n in files["map.json"]["nodes"]}
    for a, b in files["map.json"]["edges"]:
        if a not in node_state or b not in node_state:
            problems.append(f"map.json: edge {a}-{b} names an unknown circle")
    aliases = {p["alias"] for p in files["people.json"]}
    if set(files["timeline.json"]) != aliases:
        problems.append("timeline.json and people.json list different people")

    def check_placement(where, node, state):
        if state == C.ASLEEP:
            if node is not None:
                problems.append(f"{where}: asleep must have node null")
        elif node not in node_state:
            problems.append(f"{where}: unknown circle {node}")
        elif node_state[node] != state:
            problems.append(f"{where}: state {state} differs from circle {node}")

    for alias, rows in files["timeline.json"].items():
        times = [r["t"] for r in rows]
        if times != sorted(set(times)):
            problems.append(f"timeline.json: {alias} rows are not unique and in time order")
        for row in rows:
            check_placement(f"timeline.json {alias} {row['t']}", row["node"], row["state"])
    for person in files["now.json"]["people"]:
        if person["alias"] not in aliases:
            problems.append(f"now.json: unknown alias {person['alias']}")
        check_placement(f"now.json {person['alias']}", person["node"], person["state"])
    return problems[:40]


def check_signals(payload):
    """signals.json: schema, no identities, and no wording that reads as a diagnosis."""
    problems = _schema_errors("signals.json", payload)[:20]
    # Only the per-person part comes from data; the rest is fixed text from engine/signals.py.
    text = json.dumps([payload.get("people"), payload.get("onset_check"), (payload.get("possibly_asleep") or {}).get("people")])
    for pattern in LEAKS:
        found = pattern.search(text)
        if found:
            problems.append(f"signals.json: looks like an identity, not an alias: {found.group(0)[:6]}…")
    shown = json.dumps([payload.get("people"), [
        {k: r.get(k) for k in ("title", "rule", "may_mean", "what_to_do")} for r in payload.get("rules", [])
    ]]).lower()
    for word in DIAGNOSIS_WORDS:
        if word in shown:
            problems.append(f"signals.json: wording names a condition or a diagnosis: '{word}'")
    return problems


def validate_dir(directory):
    directory = Path(directory)
    files = {}
    for name in FILES:
        path = directory / name
        if path.exists():
            files[name] = json.loads(path.read_text(encoding="utf-8"))
    problems = check(files)
    signals = directory / "signals.json"
    if signals.exists():
        problems += check_signals(json.loads(signals.read_text(encoding="utf-8")))
    if problems:
        raise ContractError("Contract check failed:\n  " + "\n  ".join(problems))
    return True


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else C.DEFAULT_OUT
    try:
        validate_dir(target)
    except ContractError as error:
        print(error)
        sys.exit(1)
    print(f"OK: {target} passes the contract and privacy check.")
