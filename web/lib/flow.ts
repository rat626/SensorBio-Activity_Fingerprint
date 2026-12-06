// One person's state flow: how many hours they spend in each state, and how often one
// state was followed by another an hour (or a few hours) later. Everything here is a count
// of that person's own recorded hours. It is a pattern in past data, not a prediction of
// fact, and the page says so wherever it is shown.

import type { TimelineRow } from "./types";

export const FLOW_STATES = ["asleep", "rested", "active", "recovering", "fatigued"] as const;

/**
 * Waking hours a person needs before their own pattern is used. Below this the group's
 * pattern is shown and labelled. Same floor the state engine uses before it scales a
 * person against their own averages (24 usable hours); an engineering choice.
 */
export const MIN_OWN_WAKING_HOURS = 24;
/**
 * Times a person must have been seen in a state (with a reading the hour after) before
 * "what comes next" is taken from their own history. Below this the group's pattern is
 * used and labelled. An engineering choice, not a published number.
 */
export const MIN_OWN_SAMPLES = 5;

const HOUR_MS = 3_600_000;
const epochHour = (t: string) => Math.round(Date.parse(t) / HOUR_MS);

export interface Flow {
  /** Recorded hours in each state. */
  hours: Record<string, number>;
  total: number;
  waking: number;
  /** pairs[from][to]: hours in `from` whose very next hour was recorded in `to`. */
  pairs: Record<string, Record<string, number>>;
  /** Hours in each state that have a recorded next hour (the base for percentages). */
  followed: Record<string, number>;
}

/**
 * Counts hours per state and hour-to-hour moves. A move is counted only when the next
 * row is exactly one hour later, so gaps where the band was off are skipped.
 */
export function stateFlow(rows: TimelineRow[]): Flow {
  const flow: Flow = { hours: {}, total: 0, waking: 0, pairs: {}, followed: {} };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    flow.hours[r.state] = (flow.hours[r.state] ?? 0) + 1;
    flow.total += 1;
    if (r.state !== "asleep") flow.waking += 1;
    const next = rows[i + 1];
    if (!next || epochHour(next.t) - epochHour(r.t) !== 1) continue;
    (flow.pairs[r.state] ??= {})[next.state] = (flow.pairs[r.state][next.state] ?? 0) + 1;
    flow.followed[r.state] = (flow.followed[r.state] ?? 0) + 1;
  }
  return flow;
}

export interface Move {
  from: string;
  to: string;
  count: number;
  /** Share of the hours in `from` (that have a recorded next hour) that went to `to`. */
  share: number;
}

/** Moves between different states, most frequent first. */
export function moves(flow: Flow): Move[] {
  const out: Move[] = [];
  for (const [from, tos] of Object.entries(flow.pairs)) {
    for (const [to, count] of Object.entries(tos)) {
      if (from !== to) out.push({ from, to, count, share: count / flow.followed[from] });
    }
  }
  return out.sort((a, b) => b.count - a.count || b.share - a.share);
}

/** Share of hours in a state whose next hour was the same state. Null when never followed. */
export function stayShare(flow: Flow, state: string): number | null {
  const n = flow.followed[state];
  return n ? (flow.pairs[state]?.[state] ?? 0) / n : null;
}

export interface After {
  counts: Record<string, number>;
  /** Hours in `from` that have a reading exactly `lag` hours later. */
  n: number;
}

/** Where this person was `lag` hours after each hour spent in `from`. Skips missing hours. */
export function stateAfter(rows: TimelineRow[], from: string, lag: number): After {
  const byHour = new Map<number, string>();
  for (const r of rows) byHour.set(epochHour(r.t), r.state);
  const out: After = { counts: {}, n: 0 };
  for (const r of rows) {
    if (r.state !== from) continue;
    const later = byHour.get(epochHour(r.t) + lag);
    if (later === undefined) continue;
    out.counts[later] = (out.counts[later] ?? 0) + 1;
    out.n += 1;
  }
  return out;
}

export interface OutlookStep {
  lag: number;
  /** Most common state `lag` hours later, or null when there is nothing to count. */
  state: string | null;
  share: number;
  /** Times the top state was seen, and the times counted in all. */
  count: number;
  n: number;
}

export interface Outlook {
  from: string;
  /** "own": this person's history. "group": everyone's, because theirs is too short. */
  basis: "own" | "group";
  /** Why the group was used, when it was. */
  reason?: "few_hours" | "few_samples";
  /** Waking hours behind the pattern that is shown. */
  wakingHours: number;
  steps: OutlookStep[];
}

const merge = (parts: After[]): After => {
  const out: After = { counts: {}, n: 0 };
  for (const p of parts) {
    out.n += p.n;
    for (const [k, v] of Object.entries(p.counts)) out.counts[k] = (out.counts[k] ?? 0) + v;
  }
  return out;
};

const top = (a: After, lag: number): OutlookStep => {
  // Ties go to the earlier state in FLOW_STATES order so the answer does not flicker.
  const ranked = Object.entries(a.counts).sort((x, y) => y[1] - x[1] || FLOW_STATES.indexOf(x[0] as never) - FLOW_STATES.indexOf(y[0] as never));
  const best = ranked[0];
  return best ? { lag, state: best[0], share: best[1] / a.n, count: best[1], n: a.n } : { lag, state: null, share: 0, count: 0, n: 0 };
};

/**
 * Given the state a person is in now, the state they were most often in 1, 2 and 3 hours
 * later in their own history. Falls back to the group's history (each person counted
 * separately, then added) when the person has too few waking hours or has rarely been in
 * this state.
 */
export function outlook(rows: TimelineRow[], group: TimelineRow[][], from: string, lags = [1, 2, 3]): Outlook {
  const own = stateFlow(rows);
  const ownSteps = lags.map((lag) => stateAfter(rows, from, lag));
  const reason = own.waking < MIN_OWN_WAKING_HOURS ? "few_hours" : (ownSteps[0]?.n ?? 0) < MIN_OWN_SAMPLES ? "few_samples" : undefined;
  if (!reason || group.length === 0) {
    return { from, basis: "own", wakingHours: own.waking, steps: ownSteps.map((a, i) => top(a, lags[i])) };
  }
  const waking = group.reduce((s, g) => s + g.filter((r) => r.state !== "asleep").length, 0);
  return {
    from,
    basis: "group",
    reason,
    wakingHours: waking,
    steps: lags.map((lag) => top(merge(group.map((g) => stateAfter(g, from, lag))), lag)),
  };
}
