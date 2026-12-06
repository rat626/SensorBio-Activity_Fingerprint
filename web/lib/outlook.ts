// "What is likely next, and what to do about it", for one person.
//
// Two kinds of evidence, both shown with their numbers:
//   pattern  a count over the person's own recorded hours: of the past hours like this one,
//            how many were followed by a tired hour within the next few hours.
//   model    the three-process model of alertness (Åkerstedt, Folkard & Portin 2004; default
//            settings from Ingre et al. 2014), which the state engine runs on the person's
//            real sleep and wake hours, carried forward hour by hour as if the person
//            stays awake. Same published model, nothing fitted here.
//
// The model is a group average, not a measurement of one person. The look-ahead, the
// "likely" line and the split of the day below are our own engineering choices, not
// published numbers, and the page says so where they are used.

import { KSS_SEVERE, kssAhead } from "./alertness";
import { isSevere, kssText } from "./circadian";
import { MIN_OWN_SAMPLES, MIN_OWN_WAKING_HOURS } from "./flow";
import type { HourWindow } from "./insights";
import { dayOf, hourLabel, hourOf } from "./time";
import type { TimelineRow } from "./types";

/** How far ahead "next" looks. An engineering choice. */
export const HORIZON_HOURS = 3;
/** "Likely" means it followed in at least this share of the past hours counted. An engineering choice. */
export const LIKELY_SHARE = 0.5;

const HOUR_MS = 3_600_000;
const epochHour = (t: string) => Math.round(Date.parse(t) / HOUR_MS);

export type DayPart = "morning" | "afternoon" | "evening" | "night";
/** Morning 5 AM to noon, afternoon to 5 PM, evening to 10 PM, night after that. A plain split, not a published one. */
export const dayPart = (hour: number): DayPart => (hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : hour >= 17 && hour < 22 ? "evening" : "night");

/**
 * A tired hour: labelled Fatigued, or with predicted sleepiness of 7 or more on the
 * Karolinska scale (fatigue_risk of 1.0 or more). People without a predicted sleepiness
 * (a newly linked band) are judged on the label alone.
 */
export const isTired = (r: Pick<TimelineRow, "state" | "fatigue_risk">): boolean => r.state === "fatigued" || isSevere(r.fatigue_risk);

export interface Tally {
  /** Past hours counted that were followed by a tired hour within the horizon. */
  hits: number;
  /** Past hours counted: in the same state, with every hour of the horizon recorded. */
  n: number;
}

/**
 * Of the hours this person spent in `from` (and, when `part` is given, in that part of the
 * day), how many were followed by a tired hour within `horizon` hours. An hour is counted
 * only when all of the following `horizon` hours were recorded, so gaps cannot hide one.
 */
export function tiredWithin(rows: TimelineRow[], from: string, horizon = HORIZON_HOURS, part?: DayPart): Tally {
  const byHour = new Map<number, TimelineRow>();
  for (const r of rows) byHour.set(epochHour(r.t), r);
  const out: Tally = { hits: 0, n: 0 };
  for (const r of rows) {
    if (r.state !== from || (part && dayPart(hourOf(r.t)) !== part)) continue;
    const h = epochHour(r.t);
    const next: TimelineRow[] = [];
    for (let k = 1; k <= horizon; k++) {
      const later = byHour.get(h + k);
      if (later) next.push(later);
    }
    if (next.length < horizon) continue;
    out.n += 1;
    if (next.some(isTired)) out.hits += 1;
  }
  return out;
}

const add = (parts: Tally[]): Tally => parts.reduce((s, p) => ({ hits: s.hits + p.hits, n: s.n + p.n }), { hits: 0, n: 0 });

export interface Expectation extends Tally {
  from: string;
  part: DayPart;
  /** "own": this person's hours. "group": everyone's, because theirs are too few. */
  basis: "own" | "group";
  /** True when only hours in the same part of the day were counted. */
  samePart: boolean;
  /** Null when there was nothing to count. */
  share: number | null;
  /**
   * At least MIN_OWN_SAMPLES hours counted at this time of day, and a tired hour followed in
   * LIKELY_SHARE of them or more. A count over all times of day is shown but never called likely.
   */
  likely: boolean;
}

/**
 * The most specific count that has enough hours behind it: the person's own hours in this
 * state at this time of day, then their own hours in this state at any time, then the same
 * two for the group. The group is also used when the person has under a day of waking data.
 */
export function expectTired(rows: TimelineRow[], group: TimelineRow[][], from: string, hour: number, horizon = HORIZON_HOURS): Expectation {
  const part = dayPart(hour);
  const waking = rows.filter((r) => r.state !== "asleep").length;
  const tries: { basis: "own" | "group"; samePart: boolean; tally: () => Tally }[] = [];
  if (waking >= MIN_OWN_WAKING_HOURS) {
    tries.push({ basis: "own", samePart: true, tally: () => tiredWithin(rows, from, horizon, part) });
    tries.push({ basis: "own", samePart: false, tally: () => tiredWithin(rows, from, horizon) });
  }
  if (group.length > 0) {
    tries.push({ basis: "group", samePart: true, tally: () => add(group.map((g) => tiredWithin(g, from, horizon, part))) });
    tries.push({ basis: "group", samePart: false, tally: () => add(group.map((g) => tiredWithin(g, from, horizon))) });
  }
  let last: Expectation | null = null;
  for (const t of tries) {
    const tally = t.tally();
    const share = tally.n > 0 ? tally.hits / tally.n : null;
    last = { ...tally, from, part, basis: t.basis, samePart: t.samePart, share, likely: t.samePart && tally.n >= MIN_OWN_SAMPLES && (share ?? 0) >= LIKELY_SHARE };
    if (tally.n >= MIN_OWN_SAMPLES) return last;
  }
  // Nothing reached the floor: report the person's own broadest count, small as it is.
  const own = tiredWithin(rows, from, horizon);
  return last && last.basis === "own" ? last : { ...own, from, part, basis: "own", samePart: false, share: own.n > 0 ? own.hits / own.n : null, likely: false };
}

export interface RiskStep {
  /** Hours after the newest reading. */
  lag: number;
  /** Clock hour, 0 to 23. */
  hour: number;
  /** Predicted Karolinska Sleepiness Scale, 1 to 9. */
  kss: number;
  /** The same as a share of the severe line: kss / 7. */
  risk: number;
}

/**
 * Predicted sleepiness carried forward from one waking hour, assuming the person stays
 * awake: the alertness model's sleep pressure keeps falling and its two daily rhythms
 * follow the clock. Null when the hour has no model value. `stop` ends the projection
 * early, for example at the usual bedtime.
 */
export function riskAhead(row: TimelineRow | undefined, maxLag: number, stop?: (hour: number) => boolean): RiskStep[] | null {
  if (!row || row.state === "asleep") return null;
  const alertness = row.alertness;
  if (alertness == null || !Number.isFinite(alertness)) return null;
  const out: RiskStep[] = [];
  for (let lag = 1; lag <= maxLag; lag++) {
    const hour = (hourOf(row.t) + lag) % 24;
    if (stop?.(hour)) break;
    const kss = kssAhead(alertness, hourOf(row.t), lag);
    out.push({ lag, hour, kss, risk: kss / KSS_SEVERE });
  }
  return out;
}

/** The first projected hour at or past the severe line, or null. */
export const firstRisky = (steps: RiskStep[] | null): RiskStep | null => steps?.find((s) => isSevere(s.risk)) ?? null;

export interface WindowDays {
  /** Recorded days with at least one matching hour inside the window. */
  days: number;
  /** Recorded days with any reading inside the window. */
  of: number;
}

/** On how many recorded days a window of the day held a matching hour. */
export function windowDays(rows: TimelineRow[], w: Pick<HourWindow, "start" | "end">, pick: (r: TimelineRow) => boolean): WindowDays {
  const inside = (h: number) => (w.start < w.end ? h >= w.start && h < w.end : h >= w.start || h < w.end);
  const seen = new Set<string>();
  const hit = new Set<string>();
  for (const r of rows) {
    const h = hourOf(r.t);
    if (!inside(h)) continue;
    // A window that runs past midnight belongs to the day it started on.
    const day = w.start > w.end && h < w.end ? prevDay(dayOf(r.t)) : dayOf(r.t);
    seen.add(day);
    if (pick(r)) hit.add(day);
  }
  return { days: hit.size, of: seen.size };
}

const prevDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};

export type HeadsUp =
  /** Predicted sleepiness is at or past the severe line now, though the hour is not labelled Fatigued. */
  | { kind: "now" }
  /** The model reaches the severe line within the horizon if the person stays awake. */
  | { kind: "model"; lag: number; hour: number }
  /** In the person's own past hours like this one, at this time of day, a tired hour followed at least half the time. */
  | { kind: "pattern"; hits: number; n: number; part: DayPart };

/**
 * Whether a person looks to be heading for a tired stretch in the next few hours, for the
 * team board. Uses only that person's own hours; the group's pattern never flags anyone.
 * Returns nothing for someone asleep or already labelled Fatigued, since the board shows that.
 */
export function headsUp(rows: TimelineRow[], current: string, horizon = HORIZON_HOURS): HeadsUp | null {
  const latest = rows[rows.length - 1];
  if (!latest || current === "asleep" || current === "fatigued") return null;
  if (latest.state === current && isTired(latest)) return { kind: "now" };
  const risky = latest.state === current ? firstRisky(riskAhead(latest, horizon)) : null;
  if (risky) return { kind: "model", lag: risky.lag, hour: risky.hour };
  const e = expectTired(rows, [], current, hourOf(latest.t), horizon);
  if (e.basis === "own" && e.likely) return { kind: "pattern", hits: e.hits, n: e.n, part: e.part };
  return null;
}

export interface SleepyOutlook {
  /** Lower sorts first: now, then the soonest expected, then unknown, old readings and asleep. */
  rank: number;
  /** When severe sleepiness is expected if the person stays awake. Empty when there is nothing worth saying. */
  words: string;
  tone: "alert" | "warn" | "calm" | "muted";
  /** An old reading whose predicted sleepiness was already 7 of 9 or more. */
  likelyTired?: boolean;
}

/**
 * Order of "who needs attention first" on the team board: severe sleepiness now or within the
 * look-ahead, then by how loaded the current state is (load 0 is the heaviest, so Recovering
 * comes before Rested), then by the soonest expected crossing. Rows with no forecast, old
 * readings and people asleep come last. The order is our own choice.
 */
export function attentionRank(outlook: SleepyOutlook | null | undefined, load: number): number {
  const r = outlook?.rank ?? 85;
  if (r <= HORIZON_HOURS) return r;
  if (r >= 80) return 1000 + r;
  return 100 + load * 100 + r;
}

/**
 * How close to the usual bedtime a predicted crossing counts as ordinary bedtime sleepiness.
 * Our own setting: the same 2 hours the engine's first check counts as "close" (onset_check.window_hours).
 */
export const BEDTIME_WINDOW_HOURS = 2;

/** "9 PM": a clock hour said the way people say it. */
export const aboutHour = (hour: number): string => `${hour % 12 || 12} ${hour % 24 < 12 ? "AM" : "PM"}`;

/**
 * For the team board: when the alertness model reaches severe sleepiness (7 of 9) if this
 * person stays awake, in words. An old reading is never carried forward.
 *
 * A crossing that falls within BEDTIME_WINDOW_HOURS of the person's usual bedtime, or after
 * it, says nothing on the board: the model assumes they stay awake, and feeling sleepy around
 * one's own bedtime is ordinary, so naming it would mark nearly every row. Comparing with the
 * usual bedtime (bedHour, from the person's own recorded nights) and the size of the window
 * are our own settings, not published rules. Without a known bedtime the time is still given.
 */
export function sleepyOutlook(rows: TimelineRow[], current: string, ageMinutes?: number | null, live = false, bedHour: number | null = null): SleepyOutlook | null {
  const latest = rows[rows.length - 1];
  if (!latest) return null;
  if (isStaleAge(ageMinutes, live)) {
    const severe = current !== "asleep" && latest.state === current && isTired(latest);
    return { rank: severe ? 0.5 : 90, words: `Last seen ${aboutHour(hourOf(latest.t))}${severe ? ", likely tired" : ""}`, tone: severe ? "warn" : "muted", likelyTired: severe };
  }
  if (current === "asleep") return { rank: 95, words: "Asleep", tone: "muted" };
  if (current === "fatigued" || (latest.state === current && isTired(latest))) return { rank: 0, words: "Severe sleepiness now", tone: "alert" };
  const steps = latest.state === current ? riskAhead(latest, AHEAD_HOURS) : null;
  if (!steps) return { rank: 80, words: "No forecast yet", tone: "muted" };
  const cross = firstRisky(steps);
  if (!cross) return { rank: 70, words: "", tone: "calm" };
  // Hours from the newest reading to the usual bedtime. A bedtime at this very hour counts as now.
  const toBed = bedHour == null ? null : (Math.round(bedHour) - hourOf(latest.t) + 24) % 24;
  if (toBed != null && cross.lag >= toBed - BEDTIME_WINDOW_HOURS) return { rank: 60 + cross.lag / 100, words: "", tone: "calm" };
  return { rank: cross.lag, words: `Tired from about ${aboutHour(cross.hour)}`, tone: cross.lag <= HORIZON_HOURS ? "warn" : "calm" };
}

/**
 * Said under a Fatigued reading whose own sum of hours awake and missed sleep is under the
 * published 15.84 hour line: the label belongs to the group of similar hours the reading
 * sits closest to, not to the reading's own sum.
 */
export function effectiveNote(state: string, effective: number | null | undefined, line = 15.84): string | null {
  if (state !== "fatigued" || effective == null || !Number.isFinite(effective) || effective >= line) return null;
  return `This reading's own effective hours awake are ${(Math.round(effective * 10) / 10).toFixed(1)}, under the ${line} line; it is labelled Fatigued because its heart rate and HRV sit closest to the Fatigued group.`;
}

/** Words for the team board: a short flag, and one sentence saying why. States and counts only, no heart numbers. */
export function headsUpText(h: HeadsUp, horizon = HORIZON_HOURS, stale = false): { flag: string; why: string } {
  if (h.kind === "now") {
    return stale
      ? { flag: "High predicted sleepiness at last reading", why: "Predicted sleepiness was 7 of 9 or more at the newest reading, which is more than 90 minutes old." }
      : { flag: "High predicted sleepiness now", why: "Predicted sleepiness is 7 of 9 or more now, though this hour is not labelled Fatigued." };
  }
  if (h.kind === "model") {
    return { flag: `Tired stretch likely by ${hourLabel(h.hour, true)}`, why: `If they stay awake, predicted sleepiness reaches 7 of 9 at about ${hourLabel(h.hour)}.` };
  }
  return { flag: "Tired stretch likely", why: `In ${h.hits} of their ${h.n} past ${h.part} hours in this state, a tired hour followed within ${horizon} hours.` };
}

/**
 * A reading this old cannot say what is true now, only how things stood then. The page and
 * the team board say "last seen" instead of "now" past this age. An engineering choice.
 */
export const STALE_MINUTES = 90;
export const isStaleAge = (minutes: number | null | undefined, live = false): boolean => !live && minutes != null && minutes >= STALE_MINUTES;

/** "7 h" or "45 min", for how old a reading is. */
export const ageWords = (minutes: number): string => (minutes >= 90 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes)} min`);

export interface Verdict {
  /** One sentence that joins the measured state with predicted sleepiness. */
  text: string;
  tone: "calm" | "warn" | "alert" | "muted";
}

/**
 * The single verdict under a person's name. The state comes from heart readings and time
 * awake; predicted sleepiness comes from the alertness model. They can disagree (rested
 * heart readings after 20 hours awake), so the sentence always says both.
 */
export function heroVerdict(o: { state: string; label: string; kss: number | null; severe: boolean; hoursAwake: number | null; stale: boolean }): Verdict {
  const was = o.stale ? "was" : "is";
  const kss = o.kss != null ? kssText(o.kss) : null;
  const after = o.hoursAwake != null && o.hoursAwake > 0 ? ` after ${Math.round(o.hoursAwake)} h awake` : "";
  const then = o.stale ? " at the last reading" : "";
  if (o.state === "asleep") return { text: `Asleep${then}.`, tone: o.stale ? "muted" : "calm" };
  if (o.state === "fatigued") {
    return { text: `Fatigued${then}: low HRV with a raised heart rate, a long time awake${kss ? ` and predicted sleepiness of ${kss} of 9` : ""}.`, tone: o.stale ? "muted" : "alert" };
  }
  if (o.severe && kss) {
    return {
      text: `${o.label} by heart readings, but predicted sleepiness ${was} severe${then}: ${kss} of 9${after}. Treat this as tired, not rested.`,
      tone: o.stale ? "warn" : "alert",
    };
  }
  if (kss) return { text: `${o.label}${then}. Predicted sleepiness ${was} ${kss} of 9, under the severe line of 7.`, tone: o.stale ? "muted" : o.state === "recovering" ? "warn" : "calm" };
  return { text: `${o.label}${then}. No predicted sleepiness for this reading yet.`, tone: o.stale ? "muted" : "calm" };
}

/** How far the model is carried forward for the page and the calendar: about one waking day. An engineering choice. */
export const AHEAD_HOURS = 16;

export interface OutlookInput {
  me: boolean;
  name: string;
  rows: TimelineRow[];
  group: TimelineRow[][];
  groupName: string;
  /** The state shown as "now" (a live reading can be newer than the rows). */
  current: string;
  label: (state: string) => string;
  /** Usual state at each hour of the day, to say when a time falls after the usual bedtime. */
  usual?: (string | null)[];
  /** Minutes between the newest reading and the time the page is showing, when known. */
  ageMinutes?: number | null;
  /** True for a live band reading, which is never treated as old. */
  live?: boolean;
  /** True when the page shows a saved snapshot, so ages are counted to the snapshot and not to this minute. */
  snapshot?: boolean;
}

export interface OutlookText {
  verdict: "asleep" | "now" | "soon" | "likely" | "clear" | "stale";
  /** The lead sentence. */
  headline: string;
  /** What the past hours and the model say, with their numbers. */
  evidence: string[];
  /** What to do about it. Null when there is nothing to suggest. */
  advice: string | null;
  /** The clock hour the tired stretch is expected from, when one is. */
  fromHour: number | null;
  expectation: Expectation | null;
}


/** The lead sentence for a person's page, the numbers behind it, and a suggestion. */
export function describeOutlook({ me, name, rows, group, groupName, current, label, usual, ageMinutes, live, snapshot }: OutlookInput): OutlookText | null {
  const latest = rows[rows.length - 1];
  if (!latest) return null;
  const Who = me ? "You" : name;
  const are = me ? "are" : "is";
  const your = me ? "your" : `${name}'s`;
  const stay = me ? "you stay" : `${name} stays`;
  const State = label(current);
  const hour = hourOf(latest.t);

  // An old reading says how things stood then. Nothing is claimed about now or the next hours.
  if (isStaleAge(ageMinutes, live)) {
    const were = me ? "were" : "was";
    const kss = latest.kss ?? (latest.fatigue_risk != null ? latest.fatigue_risk * KSS_SEVERE : null);
    const severe = current !== "asleep" && isTired(latest);
    const what = current === "asleep" ? "asleep" : `${State}${severe && kss != null ? `, with predicted sleepiness of ${kssText(kss)} of 9 (7 or more is severe)` : ""}`;
    return {
      verdict: "stale",
      headline: `Last seen at ${hourLabel(hour)}, ${ageWords(ageMinutes!)} ${snapshot ? "before this snapshot" : "ago"}: ${Who} ${were} ${what}. The band has not synced since, so nothing is said about now.`,
      evidence: [
        current === "asleep"
          ? `${Who} may still be asleep, or the band may be off the wrist.`
          : severe
            ? `If ${me ? "you" : name} stayed awake after that reading, sleepiness will not have eased. If ${me ? "you" : "they"} went to sleep, the band will show it at the next sync.`
            : `Readings older than ${STALE_MINUTES} minutes are shown as "last seen" and are not used to flag the hours ahead.`,
      ],
      advice: me ? "Open the Sensor Bio app on your phone so the band syncs." : severe ? "Check in with them directly if what they are doing needs full attention." : null,
      fromHour: null,
      expectation: null,
    };
  }

  if (current === "asleep") {
    return { verdict: "asleep", headline: `${Who} ${are} asleep now.`, evidence: [], advice: null, fromHour: null, expectation: null };
  }

  const fresh = latest.state === current;
  const e = expectTired(rows, group, current, hour);
  const whose = e.basis === "own" ? `${your} ` : "";
  const where = e.basis === "group" ? ` across ${groupName}` : "";
  const kind = e.samePart ? `${e.part} ` : "";
  /** "6 of your 9 past Active evening hours", or "None of ..." */
  const counted = `${e.hits === 0 ? "None" : e.hits} of ${whose}${e.n} past ${State} ${kind}hours${where}`;
  const pattern =
    e.n === 0
      ? `There are no past ${State} hours with the next ${HORIZON_HOURS} hours recorded to count yet.`
      : `${counted} were followed by a tired hour within ${HORIZON_HOURS} hours${
          e.basis === "group" ? ` (${me ? "your" : "their"} own history is still too short to count)` : ""
        }${e.samePart ? "" : `, counting every time of day because there are too few ${e.part} hours`}.`;

  const steps = fresh ? riskAhead(latest, AHEAD_HOURS) : null;
  const cross = firstRisky(steps);
  const lateNote = cross && usual?.[cross.hour] === "asleep" ? `, after ${me ? "your" : "their"} usual bedtime` : "";
  const nowKss = kssText(latest.kss ?? (latest.fatigue_risk ?? 0) * KSS_SEVERE);
  const formula = !steps
    ? null
    : cross
      ? `If ${stay} awake, predicted sleepiness reaches 7 of 9 (severe) around ${hourLabel(cross.hour)}${lateNote} (${kssText(cross.kss)} then, ${nowKss} now).`
      : `If ${stay} awake, predicted sleepiness stays under 7 of 9 for the next ${steps.length} hours (${nowKss} now).`;
  const evidence = [pattern, formula].filter((x): x is string => !!x);
  const base = { evidence, expectation: e };

  if (current === "fatigued" || (fresh && isTired(latest))) {
    const risk = latest.fatigue_risk;
    return {
      ...base,
      verdict: "now",
      headline:
        current === "fatigued"
          ? `${Who} ${are} Fatigued now.`
          : `${Who} ${are} ${State} now, but predicted sleepiness is already ${risk != null ? `${nowKss} of 9` : "high"} (7 or more is severe).`,
      evidence: [pattern],
      advice: `If ${me ? "you" : "they"} can, take a break now and move anything that needs full attention to after sleep.`,
      fromHour: hour,
    };
  }
  if (cross && cross.lag <= HORIZON_HOURS) {
    return {
      ...base,
      verdict: "soon",
      headline: `${Who} ${are} ${State} now. If ${stay} awake, a tired stretch is likely from about ${hourLabel(cross.hour)}, ${cross.lag === 1 ? "an hour" : `${cross.lag} hours`} from now.`,
      advice: `Do what needs full attention before ${hourLabel(cross.hour)}, or take a break first.`,
      fromHour: cross.hour,
    };
  }
  if (e.likely) {
    return {
      ...base,
      verdict: "likely",
      headline: `${Who} ${are} ${State} now. ${counted} were followed by a tired hour within ${HORIZON_HOURS} hours.`,
      evidence: [formula].filter((x): x is string => !!x),
      advice: `Do what needs full attention in the next hour, or take a break first.`,
      fromHour: (hour + 1) % 24,
    };
  }
  const start = `${Who} ${are} ${State} now.`;
  const headline =
    e.n === 0 && !steps
      ? `${start} There is not enough history yet to say what usually comes next.`
      : `${start} No tired stretch is flagged for the next ${HORIZON_HOURS} hours.`;
  return {
    ...base,
    verdict: "clear",
    headline,
    advice: cross ? `Plan to finish what needs full attention before about ${hourLabel(cross.hour)}.` : null,
    fromHour: cross ? cross.hour : null,
  };
}

/**
 * The predicted sleepiness (as fatigue_risk, a share of the severe line) to check a calendar
 * event against, for each hour of a day: the recorded value where there is one; after the
 * newest reading, the model carried forward (an event then means being awake) and past its
 * reach the usual value at that clock hour.
 */
export function riskForDay(day: string, rows: TimelineRow[], usualRisk: (number | null)[], ahead = AHEAD_HOURS): (number | null)[] {
  const out: (number | null)[] = Array(24).fill(null);
  const latest = rows[rows.length - 1];
  for (const r of rows) if (dayOf(r.t) === day) out[hourOf(r.t)] = r.fatigue_risk ?? null;
  if (!latest) return usualRisk.slice();
  const nowDay = dayOf(latest.t);
  const nowHour = hourOf(latest.t);
  if (day < nowDay) return out;
  const projected = new Map<number, number>();
  for (const s of riskAhead(latest, ahead) ?? []) {
    const stepDay = nowHour + s.lag >= 24 ? nextDay(nowDay) : nowDay;
    if (stepDay === day) projected.set(s.hour, s.risk);
  }
  for (let h = 0; h < 24; h++) {
    if (day === nowDay && h <= nowHour) continue;
    out[h] = projected.get(h) ?? usualRisk[h] ?? null;
  }
  return out;
}

const nextDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};
