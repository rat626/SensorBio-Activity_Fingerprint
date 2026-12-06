"""Alias table: real participant id -> "A", "B", ... (shown as "Participant A").

The table lives in ``data/aliases.csv`` which is git-ignored. It stores ids
only (no names or emails) and is append-only, so an alias never changes once
it has been handed out.
"""

from __future__ import annotations

import csv
from pathlib import Path


def alias_label(index: int) -> str:
    """0 -> A, 25 -> Z, 26 -> AA. The contract files pair it with the label "Participant A"."""
    letters = ""
    index += 1
    while index > 0:
        index, remainder = divmod(index - 1, 26)
        letters = chr(ord("A") + remainder) + letters
    return letters


class AliasTable:
    def __init__(self, path=None):
        self.path = Path(path) if path else None
        self.by_id: dict[str, str] = {}
        if self.path and self.path.is_file():
            with self.path.open(newline="", encoding="utf-8") as handle:
                for row in csv.DictReader(handle):
                    if row.get("participant_id") and row.get("alias"):
                        self.by_id[row["participant_id"]] = row["alias"]

    def get(self, participant_id: str) -> str:
        """Return the alias for an id, assigning the next free label if new."""
        participant_id = str(participant_id)
        if participant_id not in self.by_id:
            used = set(self.by_id.values())
            index = 0
            while alias_label(index) in used:
                index += 1
            self.by_id[participant_id] = alias_label(index)
        return self.by_id[participant_id]

    def assign_all(self, participant_ids) -> dict[str, str]:
        """Assign aliases in sorted id order so a fresh build is repeatable."""
        for participant_id in sorted(str(p) for p in participant_ids):
            self.get(participant_id)
        return dict(self.by_id)

    def save(self) -> None:
        if not self.path:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(["participant_id", "alias"])
            for participant_id, alias in sorted(self.by_id.items(), key=lambda kv: (len(kv[1]), kv[1])):
                writer.writerow([participant_id, alias])
