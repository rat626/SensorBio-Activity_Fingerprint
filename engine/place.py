"""Place one reading on the nearest circle of an existing map."""
import math

from .config import FEATURES


def scale(reading, stats, features=FEATURES):
    """Z-score the features that are present. `stats` = {"mean": {}, "std": {}}."""
    scaled = {}
    for feature in features:
        value = reading.get(feature)
        if value is None or (isinstance(value, float) and math.isnan(value)):
            continue
        std = stats["std"].get(feature) or 1.0
        scaled[feature] = (float(value) - stats["mean"][feature]) / std
    return scaled


def nearest_node(scaled, nodes):
    """Nearest circle by mean squared distance over the features present in both.
    Returns (node, distance) or (None, None) when nothing can be compared."""
    best, best_distance = None, None
    for node in nodes:
        shared = [f for f in scaled if f in node["center"]]
        if not shared:
            continue
        distance = math.sqrt(
            sum((scaled[f] - node["center"][f]) ** 2 for f in shared) / len(shared)
        )
        if best_distance is None or distance < best_distance:
            best, best_distance = node, distance
    return best, best_distance


def place(reading, map_data, stats=None, states=None):
    """Put a new hour on the nearest existing circle, without rebuilding the map.

    reading:  {"hr":…, "rmssd":…, "steps":…, "temp":…, "hours_awake":…}; any
              feature may be missing, but heart rate is required.
    map_data: the dict written to map.json.
    stats:    that person's own {"mean","std"}; omit to scale against the group
              (map.json "scaling"), which is what a person with no history gets.

    states:   optional list of state keys; only circles in those states are
              considered (used for hours that are Active by heart rate).

    Returns {"node": id, "state": key, "distance": float} or node/state None.
    """
    if reading.get("hr") is None or reading["hr"] != reading["hr"]:
        return {"node": None, "state": None, "distance": None}
    scaling = stats or map_data["scaling"]
    features = map_data["scaling"]["features"]
    scaled = scale(reading, scaling, features)
    nodes = map_data["nodes"]
    if states:
        nodes = [n for n in nodes if n["state"] in states] or nodes
    node, distance = nearest_node(scaled, nodes)
    if node is None:
        return {"node": None, "state": None, "distance": None}
    return {"node": node["id"], "state": node["state"], "distance": round(distance, 3)}
