import type { MapData } from "./types";

export const MAP_W = 1000;
export const MAP_H = 640;
const PAD_X = 80;
const PAD_Y = 70;

export interface Spot {
  x: number;
  y: number;
  r: number;
}

/**
 * Turns the 0..1 positions from map.json into pixels and nudges overlapping circles apart.
 * The result depends only on map.json, so the map looks the same on every load.
 */
export function layoutMap(map: MapData): Map<string, Spot> {
  const dense = map.nodes.length > 20;
  const maxSize = Math.max(1, ...map.nodes.map((n) => n.size));
  const spots = map.nodes.map((n) => ({
    id: n.id,
    ox: PAD_X + n.x * (MAP_W - 2 * PAD_X),
    oy: PAD_Y + n.y * (MAP_H - 2 * PAD_Y),
    x: 0,
    y: 0,
    r: dense ? 9 + 12 * Math.sqrt(Math.max(n.size, 0) / maxSize) : 18 + Math.sqrt(Math.max(n.size, 1)) * 4.5,
  }));
  for (const s of spots) {
    s.x = s.ox;
    s.y = s.oy;
  }
  const gap = 3;
  for (let iter = 0; iter < 400; iter++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const a = spots[i];
        const b = spots[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        const min = a.r + b.r + gap;
        if (d >= min) continue;
        if (d < 0.01) {
          // Same spot: split along a direction fixed by the pair's order.
          const ang = ((i * 7 + j * 13) % 360) * (Math.PI / 180);
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          d = 1;
        }
        const push = (min - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
        moved = true;
      }
    }
    for (const s of spots) {
      s.x += (s.ox - s.x) * 0.015;
      s.y += (s.oy - s.y) * 0.015;
      s.x = Math.min(MAP_W - s.r - 4, Math.max(s.r + 4, s.x));
      s.y = Math.min(MAP_H - s.r - 4, Math.max(s.r + 24, s.y));
    }
    if (!moved) break;
  }
  return new Map(spots.map((s) => [s.id, { x: s.x, y: s.y, r: s.r }]));
}
