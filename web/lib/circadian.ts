// Helpers for the body-clock and sleepiness views. The numbers come from the state engine:
// the circadian fit of each person's heart rate (people.json "circadian") and, per waking
// hour, the body clock and the predicted sleepiness from the three-process model of
// alertness (timeline.json "kss", and "fatigue_risk" = kss / 7). Nothing is fitted here; when the engine has not
// written a field, the view that needs it is simply not shown.

import { KSS_SEVERE } from "./alertness";
import { hourOf } from "./time";
import type { Circadian, TimelineRow } from "./types";

/**
 * The engine's line for flagging an hour (engine/config.py). fatigue_risk is predicted
 * sleepiness as a share of the severe-sleepiness line (KSS 7), so 1.0 or more means the
 * three-process model predicts severe sleepiness.
 */
export const FATIGUE_RISK_THRESHOLD = 1.0;
/** True when a fatigue_risk value is at or past the line. */
export const isSevere = (risk: number | null | undefined): boolean => risk != null && Number.isFinite(risk) && risk >= FATIGUE_RISK_THRESHOLD;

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

export interface Sleepiness {
  /** Predicted Karolinska Sleepiness Scale, 1 (very alert) to 9 (very sleepy). */
  kss: number;
  /** The same value as a share of the severe line (KSS 7). */
  risk: number;
  severe: boolean;
}

/** An hour's predicted sleepiness from the engine's alertness model. Null when the engine gave none (asleep, or before a first recorded sleep). */
export function sleepiness(row: TimelineRow | undefined): Sleepiness | null {
  const risk = row?.fatigue_risk;
  if (risk == null || !Number.isFinite(risk)) return null;
  const kss = row?.kss != null && Number.isFinite(row.kss) ? row.kss : risk * KSS_SEVERE;
  return { kss, risk, severe: isSevere(risk) };
}

/** One decimal. A value just under 7 is rounded down so it never reads as 7.0 without being flagged. */
export const kssText = (kss: number) => (kss < KSS_SEVERE ? Math.floor(kss * 10) / 10 : kss).toFixed(1);
/** "Predicted sleepiness 7.4 of 9" */
export const sleepinessShort = (s: Sleepiness) => `Predicted sleepiness ${kssText(s.kss)} of 9`;
/** The full sentence for a tooltip. */
export const sleepinessSentence = (s: Sleepiness) => `${sleepinessShort(s)} (Karolinska Sleepiness Scale). 7 or more is severe sleepiness.`;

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

/** Hours of a timed event (minutes from midnight) where the risk is at or past the line. */
export function riskyHours(startMin: number, endMin: number, risk: (number | null | undefined)[]): number[] {
  const out: number[] = [];
  for (let h = Math.floor(startMin / 60); h * 60 < endMin && h < 24; h++) {
    const r = risk[h];
    if (isSevere(r)) out.push(h);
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

/**
 * States are given to circles of similar hours, from each circle's averages. A Fatigued hour can
 * therefore have a predicted sleepiness under 7, or none, of its own. This says so in plain words,
 * or returns null when the hour itself meets the line (or is not Fatigued).
 */
export function circleNote(row: TimelineRow | undefined, circleKss: number | null | undefined): string | null {
  if (!row || row.state !== "fatigued") return null;
  const own = sleepiness(row);
  if (own?.severe) return null;
  const circle =
    circleKss != null
      ? `That group averages a predicted sleepiness of ${kssText(circleKss)} of 9.`
      : "The rule is checked on the group's averages.";
  const hour = own ? `This hour on its own is ${kssText(own.kss)}.` : "This hour has no predicted sleepiness of its own (no recorded sleep before it).";
  return `Fatigued is the label of the group of similar hours this one belongs to, not of the single hour. ${circle} ${hour}`;
}
