"""Rule labels for circles, and the sleep-only baseline for hours."""
import math

from . import config as C


def rule_state(node):
    """State of one circle from its averages, or None when no rule fires.

    node needs: z (mean within-person z-score per feature), hr_excess_z,
    hours_awake (raw mean) and post_workout_share.
    """
    z = node["z"]
    if z["steps"] >= C.ACTIVE_STEPS_Z and (z["hr"] >= 0 or z["steps"] >= C.ACTIVE_STEPS_Z_ALONE):
        return "active"        # high steps and heart rate
    if node["post_workout_share"] >= C.RECOVERING_POST_SHARE and z["hr"] > 0:
        return "recovering"    # hours after a workout, heart rate still raised
    long_awake = node["hours_awake"] >= C.FATIGUED_HOURS_AWAKE
    if (
        long_awake
        and z["rmssd"] <= C.FATIGUED_RMSSD_Z
        and node["hr_excess_z"] >= C.FATIGUED_EXCESS_Z
    ):
        return "fatigued"      # low HRV, long awake, HR high for the movement
    if (
        not long_awake
        and z["hr"] >= C.RECOVERING_HR_Z
        and z["rmssd"] <= C.RECOVERING_RMSSD_Z
        and node["hr_excess_z"] >= C.RECOVERING_EXCESS_Z
    ):
        return "recovering"    # same raised-HR, low-HRV pattern without movement, early in the day
    if z["rmssd"] > 0 and z["hr"] < 0:
        return "rested"        # high HRV at low heart rate
    return None


def label_nodes(nodes):
    """Label every circle. Circles no rule covers take the state of the nearest
    rule-labelled circle in feature space. Adds "state" and "labelled_by"."""
    for node in nodes:
        node["state"] = rule_state(node)
        node["labelled_by"] = "rule" if node["state"] else "nearest"
    anchors = [n for n in nodes if n["labelled_by"] == "rule"]
    if not anchors:
        raise ValueError("No circle matched any state rule; check the thresholds.")
    for node in nodes:
        if node["labelled_by"] == "rule":
            continue
        nearest = min(
            anchors,
            key=lambda a: sum((a["z"][f] - node["z"][f]) ** 2 for f in C.FEATURES),
        )
        node["state"] = nearest["state"]
    return nodes


def sleep_only_state(asleep, hours_awake, sleep_hours):
    """The baseline: what sleep and wake times alone would say about this hour."""
    def missing(value):
        return value is None or (isinstance(value, float) and math.isnan(value))

    if asleep:
        return C.ASLEEP
    if missing(hours_awake):
        return "rested"
    if hours_awake >= C.SLEEP_ONLY_AWAKE_LIMIT:
        return "fatigued"
    if (
        not missing(sleep_hours)
        and sleep_hours < C.SLEEP_ONLY_SHORT_SLEEP
        and hours_awake >= C.SLEEP_ONLY_SHORT_AWAKE
    ):
        return "fatigued"
    return "rested"
