// Plain facts worked out from one person's hourly rows, for the personal map.
// Nothing here invents a score: it counts states by hour of day, measures sleep
// blocks, and applies the two published numbers the state engine already uses
// (engine/SOURCES.md, Van Dongen et al. 2003).

import { hourOf } from "./time";
import type { TimelineRow } from "./types";

/** Hours of wakefulness after which lab studies saw attention lapses begin. */
export const CRITICAL_WAKE_HOURS = 15.84;
/** Nightly sleep at which those deficits did not build up. */
export const SLEEP_NEED_HOURS = 8.16;

const HOUR_MS = 3_600_000;
const epochHour = (t: string) => Math.round(Date.parse(t) / HOUR_MS);

export interface HourProfile {
  hour: number;
  /** Recorded rows at this hour of day, over every day. */
  total: number;
  counts: Record<string, number>;
  /** Rows in Recovering or Fatigued: low HRV with a raised heart rate. */
  strained: number;
}

/** For each hour of the day, how often this person was in each state. */
export function hourProfile(rows: TimelineRow[]): HourProfile[] {
  const out: HourProfile[] = Array.from({ length: 24 }, (_, hour) => ({ hour, total: 0, counts: {}, strained: 0 }));
  for (const r of rows) {
    const p = out[hourOf(r.t)];
    if (!p) continue;
    p.total += 1;
    p.counts[r.state] = (p.counts[r.state] ?? 0) + 1;
    if (r.state === "recovering" || r.state === "fatigued") p.strained += 1;
  }
  return out;
}

export interface HourWindow {
  /** First hour of the window, 0 to 23. */
  start: number;
  /** Hour after the last one, 0 to 23 (wraps past midnight). */
  end: number;
  matches: number;
  total: number;
  share: number;
}

/**
 * The run of `width` hours of the day where `pick` is most common, as a share of recorded
 * hours. Wraps past midnight. Null when nothing matches or there is too little data.
 */
export function bestWindow(profile: HourProfile[], pick: (p: HourProfile) => number, width = 3, minPerHour = 2): HourWindow | null {
  let best: HourWindow | null = null;
  // Start the search at 6 AM so that ties go to the earlier part of the waking day.
  for (let i = 0; i < 24; i++) {
    const start = (i + 6) % 24;
    let matches = 0;
    let total = 0;
    for (let k = 0; k < width; k++) {
      const p = profile[(start + k) % 24];
      matches += pick(p);
      total += p.total;
    }
    if (total < width * minPerHour || matches === 0) continue;
    const share = matches / total;
    if (!best || share > best.share + 1e-9) best = { start, end: (start + width) % 24, matches, total, share };
  }
  return best;
}

export interface SleepBlock {
  /** Time of the first asleep hour. */
  start: string;
  /** Time of the last asleep hour. */
  end: string;
  hours: number;
}

/** Runs of asleep hours. A gap of one missing hour does not split a run. */
export function sleepBlocks(rows: TimelineRow[]): SleepBlock[] {
  const blocks: SleepBlock[] = [];
  let cur: SleepBlock | null = null;
  let lastHour = 0;
  for (const r of rows) {
    if (r.state !== "asleep") continue;
    const h = epochHour(r.t);
    if (cur && h - lastHour <= 2) {
      cur.end = r.t;
      cur.hours += 1;
    } else {
      cur = { start: r.t, end: r.t, hours: 1 };
      blocks.push(cur);
    }
    lastHour = h;
  }
  return blocks;
}

const circularMeanHour = (hours: number[]): number | null => {
  if (hours.length === 0) return null;
  const x = hours.reduce((s, h) => s + Math.cos((h / 24) * 2 * Math.PI), 0);
  const y = hours.reduce((s, h) => s + Math.sin((h / 24) * 2 * Math.PI), 0);
  const mean = (Math.atan2(y, x) / (2 * Math.PI)) * 24;
  return Math.round((mean + 24) % 24) % 24;
};

export interface SleepSummary {
  nights: number;
  averageHours: number;
  /** Usual hour of falling asleep and of waking, 0 to 23. */
  bedHour: number | null;
  wakeHour: number | null;
}

/** Main sleeps (3 hours or longer): how many, how long, and the usual times. */
export function sleepSummary(rows: TimelineRow[]): SleepSummary | null {
  const main = sleepBlocks(rows).filter((b) => b.hours >= 3);
  if (main.length === 0) return null;
  return {
    nights: main.length,
    averageHours: main.reduce((s, b) => s + b.hours, 0) / main.length,
    bedHour: circularMeanHour(main.map((b) => hourOf(b.start))),
    wakeHour: circularMeanHour(main.map((b) => (hourOf(b.end) + 1) % 24)),
  };
}

export interface WakeClock {
  asleep: boolean;
  hoursAwake: number;
  sleptHours: number;
  /** Hours of sleep missing against the 8.16 hour need. */
  shortfall: number;
  /** Hours awake plus the shortfall: what the Fatigued rule compares with 15.84. */
  effective: number;
}

/**
 * Hours awake at the newest row, and last night's sleep. Null when no main sleep was
 * recorded in the 30 hours before, since the count would then be a guess.
 */
export function wakeClock(rows: TimelineRow[]): WakeClock | null {
  const last = rows[rows.length - 1];
  if (!last) return null;
  const main = sleepBlocks(rows).filter((b) => b.hours >= 3);
  const block = main[main.length - 1];
  if (!block) return null;
  const awake = epochHour(last.t) - epochHour(block.end);
  if (awake > 30) return null;
  const shortfall = Math.max(0, SLEEP_NEED_HOURS - block.hours);
  if (last.state === "asleep") return { asleep: true, hoursAwake: 0, sleptHours: block.hours, shortfall, effective: 0 };
  return { asleep: false, hoursAwake: awake, sleptHours: block.hours, shortfall, effective: awake + shortfall };
}

/** "9 PM to midnight" for a window of hours. */
export function windowLabel(w: { start: number; end: number }): string {
  const name = (h: number) => (h === 0 ? "midnight" : h === 12 ? "noon" : `${h % 12} ${h < 12 ? "AM" : "PM"}`);
  return `${name(w.start)} to ${name(w.end)}`;
}
