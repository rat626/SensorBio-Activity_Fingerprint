// What a person's age changes, and nothing more.
//
// Age enters one rule: the heart rate at which an hour counts as Active without steps.
// That line is 40% of heart rate reserve above resting heart rate (ACSM moderate intensity,
// Garber et al. 2011), and the reserve needs a maximum heart rate, taken as
// 208 - 0.7 x age (Tanaka, Monahan & Seals 2001, measured on healthy adults aged 18 to 81).
// The engine has no ages, so it builds the sample with ASSUMED_AGE for everyone
// (engine/config.py). With a real age the line moves by 0.4 x 0.7 = 0.28 bpm per year.
//
// Nothing else uses age: the sleepiness model, the HRV rule and the time-awake rule take none,
// and no age adjustment is added here without a published source.

import { placeReading, type MapFile } from "./server/place";
import type { MapData, TimelineRow } from "./types";

export const ASSUMED_AGE = 25;
export const AGE_MIN = 18;
export const AGE_MAX = 100;
/** Oldest person measured in the laboratory part of Tanaka 2001. */
export const STUDY_MAX_AGE = 81;
const HRMAX_INTERCEPT = 208;
const HRMAX_PER_YEAR = 0.7;
const MODERATE_HRR = 0.4;
/** bpm the Active heart-rate line drops for each year of age. */
export const LINE_PER_YEAR = MODERATE_HRR * HRMAX_PER_YEAR;

/** A whole number of years from AGE_MIN to AGE_MAX, or null for anything else. */
export function parseAge(x: unknown): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isInteger(n) && n >= AGE_MIN && n <= AGE_MAX ? n : null;
}

export const maxHeartRate = (age: number) => HRMAX_INTERCEPT - HRMAX_PER_YEAR * age;

/** The Active heart-rate line from a resting heart rate and an age. */
export const moderateLine = (hrRest: number, age: number) => hrRest + MODERATE_HRR * (maxHeartRate(age) - hrRest);

/**
 * Moves a line that was worked out with ASSUMED_AGE to another age. Exact for the same resting
 * heart rate, because age only enters through the maximum.
 */
export function lineForAge(lineAtAssumedAge: number, age: number | null | undefined): number;
export function lineForAge(lineAtAssumedAge: number | null | undefined, age: number | null | undefined): number | null;
export function lineForAge(lineAtAssumedAge: number | null | undefined, age: number | null | undefined): number | null {
  if (lineAtAssumedAge == null) return null;
  return age == null ? lineAtAssumedAge : lineAtAssumedAge - LINE_PER_YEAR * (age - ASSUMED_AGE);
}

export interface AgeApplied {
  rows: TimelineRow[];
  /** The line used, bpm. */
  line: number;
  /** Waking hours that reach the new line and were not Active before: now Active. */
  becameActive: number;
  /** Start times of those hours. */
  changed: string[];
  /**
   * Hours that are Active, reach the age-25 line but not the new, higher one, and have too few
   * steps to be Active by steps. Their state without the heart-rate route needs the engine, so
   * they are left as they are and counted.
   */
  leftActive: number;
}

const ACTIVE_STEPS = 1000;

/**
 * Re-applies the engine's per-hour heart-rate rule to precomputed rows with another age: a
 * waking hour whose average heart rate reaches the line is Active, on the nearest Active circle.
 */
export function applyAge(rows: TimelineRow[], map: MapData, lineAtAssumedAge: number, age: number): AgeApplied {
  const line = lineForAge(lineAtAssumedAge, age);
  let becameActive = 0;
  let leftActive = 0;
  const changed: string[] = [];
  if (age === ASSUMED_AGE) return { rows, line, becameActive, changed, leftActive };
  const activeMap = { ...map, hr_moderate: line } as unknown as MapFile;
  const out = rows.map((r) => {
    if (r.state === "asleep" || r.hr == null) return r;
    if (r.hr >= line && r.state !== "active") {
      becameActive++;
      changed.push(r.t);
      const placed = placeReading(activeMap, { hr: r.hr, rmssd: r.rmssd, steps: r.steps });
      return { ...r, state: "active", node: placed?.state === "active" ? placed.node : null };
    }
    if (r.state === "active" && r.hr >= lineAtAssumedAge && r.hr < line && (r.steps ?? 0) < ACTIVE_STEPS) leftActive++;
    return r;
  });
  return { rows: becameActive ? out : rows, line, becameActive, changed, leftActive };
}
