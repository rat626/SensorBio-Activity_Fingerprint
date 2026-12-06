// Body signals and a person's own normal ranges, as the engine writes them to signals.json
// (engine/signals.py, engine/README.md "Body signals"). The site shows these words as they
// are: the engine's validator checks them, so nothing here rewords a card or decides one.
//
// The one thing worked out on the site is patternsFromRows: the same "own normal range"
// arithmetic as the engine, for hours that are not in the snapshot (a linked band's own
// hours). A test checks it against the engine's output for every sample person.

import { useEffect, useState } from "react";
import { DATA_BASE } from "./config";
import type { PossiblyAsleepSpec } from "./asleepCheck";
import type { StateKey, TimelineRow } from "./types";

export type SignalStatus = "flag" | "clear" | "collecting" | "unavailable";

export interface SignalRule {
  id: string;
  title: string;
  basis?: string;
  rule: string;
  needs: string;
  source: string;
  source_url?: string;
  evidence: string;
  may_mean: string;
  what_to_do: string;
  our_choices: string[];
  /** The one-tap dismissal for this card, in the engine's words, or null when it has none. */
  dismiss?: { label: string; done: string } | null;
}

/** One waking hour the rest heart rate rule looked at, and whether it looked like exercise. */
export interface HourChecked {
  t: string;
  hr: number;
  steps: number;
  exercise_likely: boolean;
  basis: "state" | "after_exercise" | "minute_heart_rate" | "hourly";
  minutes?: number;
  exercise_minutes?: number;
  reason: string;
}

export interface Signal {
  rule: string;
  status: SignalStatus;
  headline: string;
  detail?: string;
  context?: string;
  have?: number;
  need?: number;
  /** Stable id of the flagged event, for one-tap dismissal. Only on a flagged card. */
  flag_key?: string;
  hours_checked?: HourChecked[];
}

export interface Band {
  low: number;
  median: number;
  high: number;
  n: number;
}

export interface PatternState {
  state: StateKey;
  label: string;
  hours: number;
  need: number;
  ready: boolean;
  hr?: Band | null;
  rmssd?: Band | null;
  holdout_hr?: { days: number; hours: number; inside: number; share: number } | null;
}

export interface PatternLatest {
  t: string;
  state: StateKey;
  hr: number;
  status: "inside" | "above" | "below" | "collecting";
  text?: string;
}

export interface Patterns {
  status: "ready" | "collecting";
  headline: string;
  states: PatternState[];
  latest: PatternLatest | null;
}

/** The self-rating of sleepiness: the question, the scale and the sentences, in the engine's words. */
export interface SelfRatingSpec {
  question: string;
  scale: { value: number; label: string }[];
  title: string;
  collecting: string;
  summary: string;
  caveat: string;
  source?: string;
  min_pairs: number;
  close_points: number;
}

/** One row of the first check: stretches awake that ended in recorded sleep, and how many the model was close on. */
export interface OnsetCount {
  periods: number;
  close: number;
  close_plain_rule: number;
  median_gap_hours?: number | null;
}

/** The engine's first check of predicted sleepiness against recorded sleep. Never called validation or accuracy. */
export interface OnsetCheck {
  all?: OnsetCount;
  nights?: OnsetCount;
  by_person?: Record<string, OnsetCount>;
  window_hours: number;
  sentence: string;
  comparison?: string;
  method: string;
  caveat: string;
}

export interface SignalsData {
  as_of: string;
  self_rating?: SelfRatingSpec;
  onset_check?: OnsetCheck;
  possibly_asleep?: PossiblyAsleepSpec;
  product?: string;
  disclaimer: string;
  urgent: string;
  settings: { pattern_min_hours?: number; pattern_percentiles?: [number, number] } & Record<string, unknown>;
  rules: SignalRule[];
  not_available: { signal: string; reason: string }[];
  pattern_method: { labels?: string; range?: string; needs?: string; check?: string; by_construction?: string };
  summary?: { patterns?: { holdout_hours: number; holdout_inside: number; holdout_share: number; expected_share: number } } & Record<string, unknown>;
  people: Record<string, { signals: Signal[]; patterns: Patterns }>;
}

let cached: Promise<SignalsData | null> | null = null;

/** The snapshot's signals, or null when this data folder has none (the mock folder does not). */
export function loadSignals(): Promise<SignalsData | null> {
  cached ??= fetch(`${DATA_BASE}/signals.json`, { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<SignalsData>) : null))
    .then((d) => (d && Array.isArray(d.rules) && d.people ? d : null))
    .catch(() => null);
  return cached;
}

export function useSignals(): SignalsData | null {
  const [data, setData] = useState<SignalsData | null>(null);
  useEffect(() => {
    let alive = true;
    loadSignals().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

// ---- own normal ranges, the engine's arithmetic ----

export const PATTERN_LABELS: [StateKey, string][] = [
  ["asleep", "Your normal sleeping"],
  ["rested", "Your normal resting"],
  ["active", "Your normal active"],
  ["recovering", "Your normal recovering"],
  ["fatigued", "Your normal fatigued"],
];

/** The engine's settings (engine/config.py), used when signals.json does not carry them. */
export const PATTERN_MIN_HOURS = 24;
export const PATTERN_PERCENTILES: [number, number] = [5, 95];

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Percentile with straight-line interpolation between neighbours, as numpy does by default. */
export function percentile(sorted: number[], p: number): number {
  const at = ((sorted.length - 1) * p) / 100;
  const lo = Math.floor(at);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (at - lo) * (sorted[hi] - sorted[lo]);
}

function band(values: (number | null | undefined)[], [low, high]: [number, number]): Band | null {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  return { low: round1(percentile(v, low)), median: round1(percentile(v, 50)), high: round1(percentile(v, high)), n: v.length };
}

/**
 * A person's own usual heart rate and HRV range in each state, once a state has enough hours.
 * The states themselves come from the engine's fixed rules; this only describes the hours in them.
 */
export function patternsFromRows(rows: TimelineRow[], minHours = PATTERN_MIN_HOURS, pcts: [number, number] = PATTERN_PERCENTILES): Patterns {
  const states: PatternState[] = PATTERN_LABELS.map(([state, label]) => {
    const mine = rows.filter((r) => r.state === state && r.hr != null);
    const ready = mine.length >= minHours;
    const entry: PatternState = { state, label, hours: mine.length, need: minHours, ready };
    if (ready) {
      entry.hr = band(mine.map((r) => r.hr), pcts);
      entry.rmssd = band(mine.map((r) => r.rmssd), pcts);
    }
    return entry;
  });
  const ready = states.filter((s) => s.ready);
  const total = states.reduce((n, s) => n + s.hours, 0);
  const headline = ready.length
    ? `Learned ${ready.length} of your states from ${total} hours of wear.`
    : `Still collecting: ${total} hours so far. A state needs ${minHours} hours before its range is shown.`;
  let latest: PatternLatest | null = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.hr == null || !r.state) continue;
    latest = { t: r.t, state: r.state, hr: r.hr, status: "collecting" };
    const entry = states.find((s) => s.state === r.state);
    if (entry?.ready && entry.hr) {
      latest.status = r.hr > entry.hr.high ? "above" : r.hr < entry.hr.low ? "below" : "inside";
      latest.text = `Heart rate ${r.hr} bpm is ${latest.status} ${entry.label.toLowerCase()} range (${entry.hr.low} to ${entry.hr.high} bpm).`;
    }
    break;
  }
  return { status: ready.length ? "ready" : "collecting", headline, states, latest };
}
