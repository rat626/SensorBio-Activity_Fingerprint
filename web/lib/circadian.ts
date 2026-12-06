// Helpers for the body-clock views. The numbers come from the state engine: the circadian
// fit of each person's heart rate (people.json "circadian") and, per waking hour, the body
// clock and fatigue risk (timeline.json). Nothing is fitted here; when the engine has not
// written a field, the view that needs it is simply not shown.

import { hourOf } from "./time";
import type { Circadian, TimelineRow } from "./types";

/**
 * Weight of the body-clock term in the engine's fatigue risk (engine/config.py
 * CIRCADIAN_WEIGHT). An engineering choice, not a published number; it is only used here
 * to split a risk value into its two parts for the tooltip.
 */
export const CIRCADIAN_WEIGHT = 0.5;
/** The engine's line for flagging an hour (engine/config.py FATIGUE_RISK_THRESHOLD). Also an engineering choice. */
export const FATIGUE_RISK_THRESHOLD = 1.0;

const mod24 = (x: number) => ((x % 24) + 24) % 24;

export const hasFit = (c: Circadian | null | undefined): c is Circadian =>
  !!c && [c.phi, c.baseline, c.amp].every((v) => typeof v === "number" && Number.isFinite(v));

/** Fitted resting heart rate at clock hour t, with no steps. */
export const curveAt = (c: Circadian, t: number) => c.baseline - c.amp * Math.cos((2 * Math.PI * (t - c.phi)) / 24);

/** Hours since the heart-rate low at clock hour t. */
export const hoursIntoBodyDay = (c: Circadian, t: number) => mod24(t - c.phi);

/** 5.08 becomes "5:05 AM". */
export function clockTime(hours: number): string {
  const total = Math.round(mod24(hours) * 60) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export interface RiskParts {
  risk: number;
  /** Time awake plus missed sleep, as a share of the 15.84 h critical wake period. */
  pressure: number;
  /** The body-clock term: positive near the heart-rate low, negative in the body's daytime. */
  clock: number;
}

/** Splits an hour's fatigue risk into sleep pressure and the body-clock term. Null when the engine gave none. */
export function riskParts(row: TimelineRow | undefined): RiskParts | null {
  const risk = row?.fatigue_risk;
  if (risk == null || !Number.isFinite(risk)) return null;
  const clock = row?.clock_cos != null && Number.isFinite(row.clock_cos) ? CIRCADIAN_WEIGHT * row.clock_cos : 0;
  return { risk, pressure: risk - clock, clock };
}

const two = (x: number) => x.toFixed(2);
export const riskSentence = (p: RiskParts) => `Sleep pressure ${two(p.pressure)} ${p.clock < 0 ? "-" : "+"} body clock ${two(Math.abs(p.clock))} = risk ${two(p.risk)}`;

/** Mean fatigue risk at each clock hour over every recorded day. Null where there is none. */
export function usualRisk(rows: TimelineRow[]): (number | null)[] {
  const sum = Array(24).fill(0);
  const n = Array(24).fill(0);
  for (const r of rows) {
    if (r.fatigue_risk == null || !Number.isFinite(r.fatigue_risk)) continue;
    const h = hourOf(r.t);
    sum[h] += r.fatigue_risk;
    n[h] += 1;
  }
  return sum.map((s, h) => (n[h] ? s / n[h] : null));
}

/** Hours of a timed event (minutes from midnight) where the risk is above the line. */
export function riskyHours(startMin: number, endMin: number, risk: (number | null | undefined)[]): number[] {
  const out: number[] = [];
  for (let h = Math.floor(startMin / 60); h * 60 < endMin && h < 24; h++) {
    const r = risk[h];
    if (r != null && r > FATIGUE_RISK_THRESHOLD) out.push(h);
  }
  return out;
}

// A cyclic colour scale for the body clock, close to matplotlib's "twilight": pale at the
// heart-rate low, blue through the body's morning, dark twelve hours on, red through its
// evening, and back to pale. The ends meet, so hour 24 looks like hour 0.
const TWILIGHT = ["#e2d9e2", "#9ebbc9", "#6785be", "#5e43a5", "#2f1436", "#7e2254", "#b95f55", "#cfa58c", "#e2d9e2"];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Colour for a body-clock hour, 0 to 24. */
export function twilight(bodyClock: number): string {
  const pos = (mod24(bodyClock) / 24) * (TWILIGHT.length - 1);
  const i = Math.min(TWILIGHT.length - 2, Math.floor(pos));
  const f = pos - i;
  const a = rgb(TWILIGHT[i]);
  const b = rgb(TWILIGHT[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(", ")})`;
}
