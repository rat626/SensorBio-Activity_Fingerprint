import type { FeatureVector, MapData, MapNode } from "./types";

/**
 * Places a fresh reading on the nearest circle, using the centres and scaling numbers in map.json.
 * The reading is in raw units (hr in bpm, rmssd in ms, and so on). Features missing from the
 * reading are skipped, so a partial live reading can still be placed.
 */
export function placeReading(map: MapData, reading: FeatureVector): MapNode | null {
  const scaling = map.scaling;
  if (!scaling) return null;
  let best: MapNode | null = null;
  let bestDist = Infinity;
  for (const node of map.nodes) {
    if (!node.center) continue;
    let sum = 0;
    let used = 0;
    for (const f of scaling.features) {
      const raw = reading[f];
      const c = node.center[f];
      const sd = scaling.std[f];
      if (raw == null || c == null || !Number.isFinite(raw) || !sd) continue;
      const z = (raw - scaling.mean[f]) / sd;
      sum += (z - c) ** 2;
      used += 1;
    }
    if (used === 0) continue;
    const d = sum / used;
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}
