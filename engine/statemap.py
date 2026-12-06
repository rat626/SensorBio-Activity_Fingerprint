"""Build the state map: Tarun's Mapper recipe, summarised into contract nodes."""
import kmapper as km
import networkx as nx
import numpy as np
from sklearn.cluster import AgglomerativeClustering

from . import config as C
from .labels import label_nodes
from .reuse import mapper


def run_mapper(prepared):
    """Lens, cover and per-person z-scores exactly as sensorbio-mapper/mapper.py;
    only the clusterer differs (see config)."""
    mapper.FEATURES = list(C.FEATURES)
    z_scored = mapper.zscore_per_person(prepared)
    lens = prepared[["clock_cos", "clock_sin"]].to_numpy(dtype=float)
    graph = km.KeplerMapper(verbose=0).map(
        lens=lens,
        X=z_scored.to_numpy(dtype=float),
        cover=km.Cover(n_cubes=mapper.N_CUBES, perc_overlap=mapper.OVERLAP),
        clusterer=AgglomerativeClustering(
            n_clusters=None,
            distance_threshold=C.WARD_DISTANCE_THRESHOLD,
            linkage="ward",
        ),
    )
    return graph, z_scored


def summarise(graph, prepared, z_scored):
    """One record per circle: centre, raw means and the stats the rules need.
    Drops tiny circles and exact duplicates, then numbers circles by body clock."""
    excess_z = prepared.groupby("person")["hr_excess"].transform(
        lambda col: (col - col.mean()) / col.std()
    ).fillna(0)

    hrv_z = prepared.groupby("person")["ln_rmssd"].transform(
        lambda col: (col - col.mean()) / col.std()
    ).fillna(0)

    seen, records = {}, []
    for key, members in graph["nodes"].items():
        members = sorted(set(members))
        if len(members) < C.MIN_NODE_HOURS:
            continue
        signature = tuple(members)
        if signature in seen:
            seen[signature]["keys"].append(key)
            continue
        rows = prepared.iloc[members]
        record = {
            "keys": [key],
            "members": members,
            "size": len(members),
            "n_people": int(rows["person"].nunique()),
            "body_clock": mapper._circular_mean_hours(rows["body_clock"]),
            "z": {f: float(z_scored.iloc[members][f].mean()) for f in C.FEATURES},
            "means": {f: float(rows[f].mean()) for f in C.FEATURES},
            "steps": float(rows["steps"].mean()),
            "hr_reserve": float(rows["hr_reserve"].mean()),
            "kss": float(rows["kss"].mean()),
            "alertness": float(rows["alertness"].mean()),
            "hr_z": float(z_scored.iloc[members]["hr"].mean()),
            "hrv_z": float(hrv_z.iloc[members].mean()),
            "effective_awake": float(rows["effective_awake"].mean()),
            "hr_excess_z": float(excess_z.iloc[members].mean()),
            "post_workout_share": float(rows["post_workout"].mean()),
        }
        seen[signature] = record
        records.append(record)

    for record in records:
        # cos of the circular-mean body clock, so it stays within -1..1
        record["clock_cos"] = float(np.cos(2 * np.pi * record["body_clock"] / 24))
    records.sort(key=lambda r: (r["body_clock"], r["members"]))
    for number, record in enumerate(records):
        record["id"] = f"n{number}"
        record["center"] = record["z"]
    return records


def edges_between(graph, records):
    key_to_id = {key: r["id"] for r in records for key in r["keys"]}
    edges = set()
    for source, targets in graph["links"].items():
        for target in targets:
            a, b = key_to_id.get(source), key_to_id.get(target)
            if a and b and a != b:
                edges.add(tuple(sorted((a, b), key=lambda i: int(i[1:]))))
    return sorted(edges, key=lambda e: (int(e[0][1:]), int(e[1][1:])))


def layout(records, edges):
    """Fixed x, y in 0..1. Starts from the body-clock ring and relaxes with a
    seeded spring layout, so the map is identical on every run and load."""
    network = nx.Graph()
    start = {}
    for record in records:
        network.add_node(record["id"])
        angle = 2 * np.pi * record["body_clock"] / 24
        start[record["id"]] = (np.sin(angle), np.cos(angle))  # low at top, clockwise
    network.add_edges_from(edges)
    positions = nx.spring_layout(network, pos=start, seed=0, iterations=60, k=0.35)
    xs = np.array([positions[r["id"]][0] for r in records])
    ys = np.array([positions[r["id"]][1] for r in records])

    def unit(values):
        span = values.max() - values.min()
        return np.full_like(values, 0.5) if span == 0 else 0.05 + 0.9 * (values - values.min()) / span

    for record, x, y in zip(records, unit(xs), unit(-ys)):  # screen y grows downward
        record["x"], record["y"] = round(float(x), 4), round(float(y), 4)
    return records


def build_map(prepared):
    """prepared rows -> (nodes with state/x/y/center, edges)."""
    graph, z_scored = run_mapper(prepared)
    records = summarise(graph, prepared, z_scored)
    if not records:
        raise ValueError("Mapper produced no circles; not enough usable hours.")
    label_nodes(records)
    edges = edges_between(graph, records)
    layout(records, edges)
    return records, edges
