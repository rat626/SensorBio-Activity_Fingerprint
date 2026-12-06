// Places a live reading on the nearest circle of map.json without running Python.
//
// The engine exports, per circle, its centre in the scaled feature space, and the
// scaling numbers. A live reading only has some of the features (no skin
// temperature, HRV sometimes missing), so the distance uses only the features
// present in both the reading and the centre.

export type MapNode = {
  id: string;
  state: string;
  center?: Record<string, number> | number[];
  centre?: Record<string, number> | number[];
  means?: Record<string, number>;
};

export type Placement = {
  features?: string[];
  mean?: Record<string, number> | number[];
  std?: Record<string, number> | number[];
  scale?: Record<string, number> | number[];
  transform?: Record<string, string>;
};

export type MapFile = {
  nodes: MapNode[];
  placement?: Placement;
  scaling?: Placement;
  /** Group heart rate (bpm) at or above which a reading is Active. */
  hr_moderate?: number;
};

export type Placed = { node: string; state: string; distance: number; features_used: string[]; method: "scaled" | "means" };

const pick = (v: Record<string, number> | number[] | undefined, name: string, i: number): number | undefined =>
  v === undefined ? undefined : Array.isArray(v) ? v[i] : v[name];

const transform = (kind: string | undefined, x: number) => (kind === "log1p" ? Math.log1p(Math.max(0, x)) : x);

export function placeReading(map: MapFile, reading: Record<string, number | null | undefined>): Placed | null {
  // The engine's rule: a heart rate at or above the moderate-intensity line counts
  // as Active whatever the other features say, so only Active circles are candidates.
  const all = map.nodes ?? [];
  const hr = reading.hr;
  const active = all.filter((n) => n.state === "active");
  const forceActive = typeof hr === "number" && typeof map.hr_moderate === "number" && hr >= map.hr_moderate && active.length > 0;
  const nodes = forceActive ? active : all;
  if (!nodes.length) return null;
  const p = map.placement ?? map.scaling;
  const centreOf = (n: MapNode) => n.center ?? n.centre;

  if (p?.features?.length && nodes.some((n) => centreOf(n))) {
    const feats = p.features;
    const z: (number | null)[] = feats.map((f, i) => {
      const x = reading[f];
      const mean = pick(p.mean, f, i);
      const sd = pick(p.std ?? p.scale, f, i);
      if (x === null || x === undefined || !Number.isFinite(x) || mean === undefined || !sd) return null;
      return (transform(p.transform?.[f], x) - mean) / sd;
    });
    const used = feats.filter((_, i) => z[i] !== null);
    if (used.length) {
      let best: Placed | null = null;
      for (const n of nodes) {
        const c = centreOf(n);
        if (!c) continue;
        let sum = 0;
        let k = 0;
        feats.forEach((f, i) => {
          const ci = pick(c, f, i);
          if (z[i] === null || ci === undefined || !Number.isFinite(ci)) return;
          sum += (z[i]! - ci) ** 2;
          k++;
        });
        if (!k) continue;
        const d = Math.sqrt(sum / k);
        if (!best || d < best.distance) best = { node: n.id, state: n.state, distance: d, features_used: used, method: "scaled" };
      }
      if (best) return best;
    }
  }

  // Fallback when map.json has no centres: compare against each circle's raw
  // means, scaling each feature by its spread across circles.
  const feats = ["hr", "rmssd", "steps", "hours_awake"].filter(
    (f) => reading[f] !== null && reading[f] !== undefined && nodes.some((n) => Number.isFinite(n.means?.[f])),
  );
  if (!feats.length) return null;
  const spread: Record<string, number> = {};
  for (const f of feats) {
    const xs = nodes.map((n) => n.means?.[f]).filter((x): x is number => Number.isFinite(x));
    const m = xs.reduce((s, x) => s + x, 0) / xs.length;
    spread[f] = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length) || 1;
  }
  let best: Placed | null = null;
  for (const n of nodes) {
    let sum = 0;
    let k = 0;
    for (const f of feats) {
      const c = n.means?.[f];
      if (!Number.isFinite(c)) continue;
      sum += (((reading[f] as number) - (c as number)) / spread[f]) ** 2;
      k++;
    }
    if (!k) continue;
    const d = Math.sqrt(sum / k);
    if (!best || d < best.distance) best = { node: n.id, state: n.state, distance: d, features_used: feats, method: "means" };
  }
  return best;
}
