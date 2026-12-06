// The 24-hour ring ("Around the clock"): geometry and the plain sentences beside it. The ring is a
// port of the one in Tarun's Circadian-Fingerprint project (web/ring.js there), redrawn for this
// site and fed from data Vigil already has. It is a clock: midnight at the top, clockwise. It is
// a separate picture from the state map, which is not a clock.
import { clockTime } from "./circadian";
import { hourLabel } from "./time";
import type { StateKey } from "./types";

export const mod24 = (h: number) => ((h % 24) + 24) % 24;

export const RING = { size: 400, c: 200, rPhase: 138, wPhase: 30, rSleep: 114, rDots: 96, rEvent: 162, rTick: 180 };

/** Angle of a clock hour: 0 h at the top, clockwise. */
export const ringAngle = (h: number) => (mod24(h) / 24) * 2 * Math.PI - Math.PI / 2;

export function ringPoint(h: number, r: number): [number, number] {
  const a = ringAngle(h);
  return [RING.c + r * Math.cos(a), RING.c + r * Math.sin(a)];
}

const f = (n: number) => n.toFixed(2);

/** SVG path of the arc from one clock hour to another, clockwise. Equal ends mean the whole day. */
export function ringArc(from: number, to: number, r: number): string {
  let span = mod24(to - from);
  if (span === 0) span = 24;
  const [x1, y1] = ringPoint(from, r);
  if (span >= 24) {
    const [xm, ym] = ringPoint(from + 12, r);
    return `M ${f(x1)} ${f(y1)} A ${r} ${r} 0 1 1 ${f(xm)} ${f(ym)} A ${r} ${r} 0 1 1 ${f(x1)} ${f(y1)}`;
  }
  const [x2, y2] = ringPoint(from + span, r);
  return `M ${f(x1)} ${f(y1)} A ${r} ${r} 0 ${span > 12 ? 1 : 0} 1 ${f(x2)} ${f(y2)}`;
}

export interface Phase {
  key: StateKey;
  /** Clock hours, clockwise. `to` can be smaller than `from` when the run crosses midnight. */
  from: number;
  to: number;
}

/** Runs of the same usual state around the day, joined across midnight. Hours with no usual state are left open. */
export function phaseArcs(usual: (StateKey | null)[]): Phase[] {
  const out: Phase[] = [];
  for (let h = 0; h < 24; h++) {
    const key = usual[h];
    if (!key) continue;
    const last = out[out.length - 1];
    if (last && last.key === key && last.to === h) last.to = h + 1;
    else out.push({ key, from: h, to: h + 1 });
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (out.length > 1 && first.from === 0 && last.to === 24 && first.key === last.key) {
    first.from = last.from;
    out.pop();
  }
  return out.map((p) => ({ ...p, to: p.to % 24 }));
}

/** How many of the others have a later heart-rate low than this one. */
export function lowRank(phi: number, others: number[]): { later: number; of: number } {
  return { later: others.filter((o) => o > phi).length, of: others.length };
}

/** Shortest way round the clock from a to b, in hours: positive when b is later. */
export function hourGap(a: number, b: number): number {
  const d = mod24(b - a);
  return d > 12 ? d - 24 : d;
}

export interface CompareSide {
  /** "You" or "Participant C". */
  name: string;
  /** "Your" or "Participant C's". */
  poss: string;
  phi: number | null;
  usual: (StateKey | null)[];
}

/** Plain sentences on how two people's days differ. Counts only, no judgement of either person. */
export function compareLines(a: CompareSide, b: CompareSide, labelOf: (key: StateKey) => string): string[] {
  const lines: string[] = [];
  if (a.phi != null && b.phi != null) {
    const gap = hourGap(a.phi, b.phi);
    const size = Math.abs(gap);
    lines.push(
      size < 0.25
        ? `${a.poss} heart rate and ${b.poss} are lowest at about the same time, around ${clockTime(a.phi)}.`
        : `${a.poss} heart rate is lowest around ${clockTime(a.phi)} and ${b.poss} around ${clockTime(b.phi)}, ${size.toFixed(1)} ${size.toFixed(1) === "1.0" ? "hour" : "hours"} ${gap > 0 ? "later" : "earlier"}.`,
    );
  }
  const both = Array.from({ length: 24 }, (_, h) => h).filter((h) => a.usual[h] && b.usual[h]);
  const differ = both.filter((h) => a.usual[h] !== b.usual[h]);
  if (both.length > 0) {
    lines.push(
      differ.length === 0
        ? `In the ${both.length} hours both have data for, the usual state is the same.`
        : `The usual state differs in ${differ.length} of the ${both.length} hours both have data for.`,
    );
    // Waking differences first: one asleep and one awake says less about the day.
    const awake = differ.filter((h) => a.usual[h] !== "asleep" && b.usual[h] !== "asleep");
    for (const h of (awake.length > 0 ? awake : differ).slice(0, 3)) {
      lines.push(`At ${hourLabel(h)}: ${a.name} usually ${labelOf(a.usual[h]!)}, ${b.name} usually ${labelOf(b.usual[h]!)}.`);
    }
  }
  return lines;
}
