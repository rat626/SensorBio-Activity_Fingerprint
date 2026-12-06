"""Synthetic hourly table for tests only. Product files never use it."""
import numpy as np
import pandas as pd
import pytest


def make_table(people=("A", "B", "C", "D"), days=4, seed=0, thin=None):
    """Hourly rows in the feed/ shape. `thin` = alias with only a few hours."""
    rng = np.random.default_rng(seed)
    rows = []
    for index, alias in enumerate(people):
        base_hr, base_rmssd = 62 + 4 * index, 55 - 3 * index
        n_days = 1 if alias == thin else days
        for day in range(n_days):
            date = pd.Timestamp("2026-12-01", tz="America/Chicago") + pd.Timedelta(days=day)
            # Sleep 03:00 to 09:00, so the last waking hours (00:00 to 02:59)
            # are long after waking and deep in the body-clock night.
            wake = date + pd.Timedelta(hours=9)
            onset = date + pd.Timedelta(hours=3)
            hours = range(8, 14) if alias == thin else range(24)
            for hour in hours:
                ts = date + pd.Timedelta(hours=hour)
                asleep = 3 <= hour < 9
                awake_for = (hour - 9) % 24
                workout = (not asleep) and hour == 17 and day % 2 == 0
                after = (not asleep) and hour in (18, 19) and day % 2 == 0
                late = hour < 3
                steps = 0 if asleep else (4000 if workout else rng.integers(0, 600))
                hr = base_hr - 8 * np.cos(2 * np.pi * (hour - 1) / 24) + steps * 0.008
                rmssd = base_rmssd + 10 * np.cos(2 * np.pi * (hour - 4) / 24)
                if after:
                    hr, rmssd = hr + 14, rmssd - 14
                if late:
                    hr, rmssd = hr + 10, rmssd - 18
                rows.append({
                    "alias": alias,
                    "timestamp": ts.isoformat(),
                    "hr": hr + rng.normal(0, 2),
                    "rmssd": max(8, rmssd + rng.normal(0, 3)),
                    "steps": steps,
                    "temp": 31 + rng.normal(0, 0.6),
                    "asleep": asleep,
                    "workout": workout,
                    "sleep_onset": (onset if hour >= 9 else onset - pd.Timedelta(days=1)).isoformat(),
                    "wake_time": (wake if hour >= 9 else wake - pd.Timedelta(days=1)).isoformat(),
                })
    return pd.DataFrame(rows)


@pytest.fixture(scope="session")
def built():
    from engine.build import build
    from engine.table import normalise

    files, extras = build(normalise(make_table()))
    return files, extras


@pytest.fixture(scope="session")
def built_with_thin():
    from engine.build import build
    from engine.table import normalise

    files, extras = build(normalise(make_table(people=("A", "B", "C", "D", "E"), thin="E")))
    return files, extras
