"""Rule labels for circles, and the sleep-only baseline for hours."""
import math

from . import config as C


def is_strained(node):
    """HRV meaningfully below, and heart rate meaningfully above, the person's
    own baseline (smallest worthwhile change, Buchheit 2014)."""
    return node["hrv_z"] <= -C.SWC_SD and node["hr_excess_z"] >= C.SWC_SD


def rule_state(node):
    """State of one circle from its averages, or None when no rule fires.

    node needs: steps (raw mean per hour), hr_reserve (mean share of heart
    rate reserve), hrv_z (mean z of Ln rMSSD), hr_z,
    hr_excess_z, effective_awake (hours awake plus last night's sleep
    shortfall) and clock_cos (+1 at the person's HR low, -1 at the daytime peak). Sources for every number: engine/SOURCES.md.
    """
    if node["steps"] >= C.ACTIVE_STEPS_PER_HOUR:
        return "active"        # moving at least 10 min of moderate cadence per hour
    if node["hr_reserve"] >= C.MODERATE_HRR:
        return "active"        # heart rate at moderate intensity, with or without steps
    if (
        is_strained(node)
        and node["effective_awake"] >= C.CRITICAL_WAKE_HOURS
        and node["clock_cos"] > 0
    ):
        return "fatigued"      # strained, past the critical wake period, near the HR low
    if is_strained(node):
        return "recovering"    # strained, but not long awake or not near the HR low
    if node["hrv_z"] >= 0 and node["hr_z"] <= 0:
        return "rested"        # HRV at or above, heart rate at or below, own baseline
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


def fatigue_risk(effective_awake, clock_cos):
    """Two-process score (Borbely 1982): sleep pressure plus body clock.
    Sleep pressure = effective hours awake / 15.84; body clock = weight x
    clock_cos. Above FATIGUE_RISK_THRESHOLD is flagged. The weight and the
    threshold are ours and uncalibrated."""
    return effective_awake / C.CRITICAL_WAKE_HOURS + C.CIRCADIAN_WEIGHT * clock_cos


def effective_awake(hours_awake, sleep_hours):
    """Hours awake plus last night's shortfall against the 8.16 h sleep need:
    Van Dongen's excess wakefulness, counted over one night."""
    def missing(value):
        return value is None or (isinstance(value, float) and math.isnan(value))

    if missing(hours_awake):
        return float("nan")
    debt = 0.0 if missing(sleep_hours) else max(0.0, C.SLEEP_NEED_HOURS - sleep_hours)
    return hours_awake + debt


def sleep_only_state(asleep, hours_awake, sleep_hours):
    """The baseline: what sleep and wake times alone would say about this hour.
    Fatigued once wakefulness, including last night's shortfall, passes the
    critical wake period (Van Dongen et al. 2003)."""
    if asleep:
        return C.ASLEEP
    effective = effective_awake(hours_awake, sleep_hours)
    if effective == effective and effective >= C.CRITICAL_WAKE_HOURS:
        return "fatigued"
    return "rested"
