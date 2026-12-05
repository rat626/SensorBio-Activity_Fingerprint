"""Validation chart: HRV across states."""
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
from scipy.stats import mannwhitneyu

from . import config as C


def hrv_by_state(table, timeline, per_person_stats, path):
    """Box plot of each waking hour's HRV (as a z-score against the person's
    own average) by state. Returns the summary numbers."""
    state_of = {
        (person, row["t"]): row["state"] for person, rows in timeline.items() for row in rows
    }
    frame = table[~table["asleep"]].dropna(subset=["rmssd"]).copy()
    frame["t"] = frame["timestamp"].map(
        lambda ts: pd.Timestamp(ts).tz_convert(C.TIMEZONE).isoformat(timespec="seconds")
    )
    frame["state"] = [state_of.get(key) for key in zip(frame["person"], frame["t"])]
    frame = frame.dropna(subset=["state"])
    frame["rmssd_z"] = [
        (value - per_person_stats[person]["mean"]["rmssd"]) / per_person_stats[person]["std"]["rmssd"]
        for person, value in zip(frame["person"], frame["rmssd"])
    ]

    summary = {}
    for state in C.STATE_KEYS:
        rows = frame[frame["state"] == state]
        summary[state] = {
            "hours": int(len(rows)),
            "people": int(rows["person"].nunique()),
            "rmssd_ms_mean": round(float(rows["rmssd"].mean()), 1) if len(rows) else None,
            "rmssd_z_mean": round(float(rows["rmssd_z"].mean()), 2) if len(rows) else None,
        }
    fatigued = frame.loc[frame["state"] == "fatigued", "rmssd_z"]
    rested = frame.loc[frame["state"] == "rested", "rmssd_z"]
    if len(fatigued) and len(rested):
        test = mannwhitneyu(fatigued, rested, alternative="less")
        summary["fatigued_lower_than_rested_p"] = float(f"{test.pvalue:.3g}")

    colors = {s["key"]: s["color"] for s in C.STATES}
    labels = {s["key"]: s["label"] for s in C.STATES}
    present = [s for s in C.STATE_KEYS if summary[s]["hours"]]
    figure, axis = plt.subplots(figsize=(7.5, 4.5))
    boxes = axis.boxplot(
        [frame.loc[frame["state"] == s, "rmssd_z"] for s in present],
        patch_artist=True, widths=0.55, medianprops={"color": "#222"},
    )
    for box, state in zip(boxes["boxes"], present):
        box.set_facecolor(colors[state])
        box.set_alpha(0.85)
    axis.set_xticks(range(1, len(present) + 1))
    axis.set_xticklabels([f"{labels[s]}\n{summary[s]['hours']} hours" for s in present])
    axis.axhline(0, color="#999", linewidth=0.8, linestyle="--")
    axis.set_ylabel("HRV (RMSSD) vs the person's own average, z-score")
    axis.set_title("HRV by state, waking hours")
    figure.text(
        0.01, 0.01,
        "States are rule-labelled and HRV is one input to the rules, so this shows "
        "the labels behave as intended; it is not independent proof.",
        fontsize=7, color="#555",
    )
    figure.tight_layout(rect=(0, 0.04, 1, 1))
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    figure.savefig(path, dpi=160)
    plt.close(figure)
    return summary
