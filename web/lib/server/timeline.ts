// Builds one person's hourly rows straight from the Sensor Bio REST API, in the same
// shape as timeline.json, so the personal map and a team's board can show a linked
// band without the Python engine.
//
// Each waking hour is placed on the nearest circle of the shared map with the group's
// scaling (the same method as the Live dot), so it is an approximation of what the
// engine would say with the person's own averages.

import { isoWithOffset, ms, sbGet, type SbAuth } from "./sensorbio";
import { lineForAge } from "../age";
import { placeReading, type MapFile } from "./place";

const HOUR = 3_600_000;
const DEFAULT_OFFSET = -360; // US Central standard time
const CRITICAL_WAKE_HOURS = 15.84;
const SLEEP_NEED_HOURS = 8.16;

type Biometric = { timestamp: number; tz_offset_mins?: number; bpm?: number; hrv?: number };
type SleepSession = { sleep_onset?: number; wakeup_time?: number; start_timestamp?: number; end_timestamp?: number };
type StepDetails = { metrics?: { type?: string; timeseries?: { time?: string; value?: number }[] }[] };

export interface BuiltRow {
  t: string;
  node: string | null;
  state: string;
  hr: number | null;
  rmssd: number | null;
  steps: number | null;
  sleep_only_state: string | null;
}

export interface BuiltTimeline {
  as_of: string;
  rows: BuiltRow[];
  /** Minutes since the newest heart-rate reading, or null when there is none in range. */
  reading_age_minutes: number | null;
  tz_offset_mins: number;
  /** The age the Active heart-rate line was worked out with, or null when 25 was assumed. */
  age: number | null;
  /** The Active heart-rate line used, bpm, or null when the map has none. */
  hr_moderate: number | null;
}

const localDate = (t: number, offset: number) => new Date(t + offset * 60_000).toISOString().slice(0, 10);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

/** Readings between two times. The API pages oldest-first from a cursor and has no end bound. */
async function biometricsBetween(auth: SbAuth, fromMs: number, toMs: number): Promise<Biometric[]> {
  const all: Biometric[] = [];
  let cursor = fromMs;
  for (let page = 0; page < 10; page++) {
    const r = await sbGet<{ data?: Biometric[] }>(auth, "/v1/biometrics", { "last-timestamp": cursor, limit: 50 });
    const rows = r.json?.data ?? [];
    if (!rows.length) break;
    all.push(...rows);
    const last = Math.max(...rows.map((d) => ms(d.timestamp)));
    if (last <= cursor || last >= toMs) break;
    cursor = last;
  }
  return all.map((d) => ({ ...d, timestamp: ms(d.timestamp) })).filter((d) => d.timestamp >= fromMs && d.timestamp < toMs);
}

/**
 * `age` is the person's own age when they gave one. It moves the heart-rate line for Active
 * (see lib/age.ts) and changes nothing else.
 */
export async function buildTimeline(auth: SbAuth, groupMap: MapFile, days: number, now = Date.now(), age: number | null = null): Promise<BuiltTimeline> {
  const line = lineForAge(groupMap.hr_moderate, age);
  const map: MapFile = line == null ? groupMap : { ...groupMap, hr_moderate: line };
  const span = Math.min(Math.max(days, 1), 7);
  // Midnight of the first local day, assuming Central until a reading says otherwise.
  const startDay = localDate(now - (span - 1) * 24 * HOUR, DEFAULT_OFFSET);
  const from = Date.parse(`${startDay}T00:00:00Z`) - DEFAULT_OFFSET * 60_000;

  // Half-day chunks in parallel keep each chain of pages short.
  const chunks: [number, number][] = [];
  for (let t = from; t < now; t += 12 * HOUR) chunks.push([t, Math.min(t + 12 * HOUR, now)]);
  const dates: string[] = [];
  for (let t = from - 24 * HOUR; t <= now; t += 24 * HOUR) dates.push(localDate(t + 12 * HOUR, DEFAULT_OFFSET));

  const [bioChunks, stepDays, sleepDays] = await Promise.all([
    Promise.all(chunks.map(([a, b]) => biometricsBetween(auth, a, b).catch(() => [] as Biometric[]))),
    Promise.all(dates.slice(1).map((date) => sbGet<StepDetails>(auth, "/v1/step/details", { date, granularity: "day" }).catch(() => null))),
    Promise.all(dates.map((date) => sbGet<{ data?: SleepSession[] }>(auth, "/v1/sleep", { date }).catch(() => null))),
  ]);

  const seen = new Set<number>();
  const bio = bioChunks
    .flat()
    .filter((d) => (seen.has(d.timestamp) ? false : (seen.add(d.timestamp), true)))
    .sort((a, b) => a.timestamp - b.timestamp);
  const offset = bio.length ? (bio[bio.length - 1].tz_offset_mins ?? DEFAULT_OFFSET) : DEFAULT_OFFSET;

  // Hourly step buckets: `time` ends in Z but holds the local hour.
  const steps = new Map<string, number>();
  const stepDates = new Set<string>();
  dates.slice(1).forEach((date, i) => {
    const res = stepDays[i];
    if (res?.status !== 200) return;
    stepDates.add(date);
    for (const p of res.json?.metrics?.find((m) => m.type === "Steps")?.timeseries ?? []) {
      if (p.time) steps.set(`${date}T${String(new Date(p.time).getUTCHours()).padStart(2, "0")}`, p.value ?? 0);
    }
  });

  const sleeps: [number, number][] = [];
  for (const res of sleepDays) {
    for (const s of res?.json?.data ?? []) {
      const a = ms(s.sleep_onset ?? s.start_timestamp ?? 0);
      const b = ms(s.wakeup_time ?? s.end_timestamp ?? 0);
      if (a > 0 && b > a && !sleeps.some(([x, y]) => x === a && y === b)) sleeps.push([a, b]);
    }
  }
  sleeps.sort((x, y) => x[0] - y[0]);

  const rows: BuiltRow[] = [];
  let lastHrv: { t: number; v: number } | null = null;
  let i = 0;
  const firstHour = Math.floor((from + offset * 60_000) / HOUR) * HOUR - offset * 60_000;
  for (let hs = firstHour; hs < now; hs += HOUR) {
    const he = hs + HOUR;
    const inHour: Biometric[] = [];
    while (i < bio.length && bio[i].timestamp < he) {
      if (bio[i].timestamp >= hs) inHour.push(bio[i]);
      i++;
    }
    const hr = mean(inHour.map((d) => d.bpm ?? 0).filter((x) => x > 0));
    const hrvs = inHour.filter((d) => (d.hrv ?? 0) > 0);
    if (hrvs.length) lastHrv = { t: hrvs[hrvs.length - 1].timestamp, v: hrvs[hrvs.length - 1].hrv ?? 0 };
    // Many readings carry no HRV, so the newest value from the last two hours stands in.
    const rmssd = mean(hrvs.map((d) => d.hrv ?? 0)) ?? (lastHrv && he - lastHrv.t <= 2 * HOUR ? lastHrv.v : null);

    const mid = hs + HOUR / 2;
    const date = localDate(hs, offset);
    const hourKey = `${date}T${String(new Date(hs + offset * 60_000).getUTCHours()).padStart(2, "0")}`;
    const stepCount = stepDates.has(date) ? (steps.get(hourKey) ?? 0) : null;
    const asleep = sleeps.some(([a, b]) => mid >= a && mid < b);
    const t = isoWithOffset(hs, offset);

    if (asleep) {
      rows.push({ t, node: null, state: "asleep", hr: round1(hr), rmssd: round1(rmssd), steps: stepCount, sleep_only_state: "asleep" });
      continue;
    }
    if (hr === null) continue; // no reading this hour: the band was off or has not synced

    const lastSleep = [...sleeps].reverse().find(([, b]) => b <= mid);
    const hoursAwake = lastSleep && mid - lastSleep[1] <= 48 * HOUR ? (mid - lastSleep[1]) / HOUR : null;
    const placed = placeReading(map, { hr, rmssd, steps: stepCount, hours_awake: hoursAwake });
    if (!placed) continue;
    let sleepOnly: string | null = null;
    if (hoursAwake !== null && lastSleep) {
      const slept = (lastSleep[1] - lastSleep[0]) / HOUR;
      sleepOnly = hoursAwake + Math.max(0, SLEEP_NEED_HOURS - slept) >= CRITICAL_WAKE_HOURS ? "fatigued" : "rested";
    }
    rows.push({ t, node: placed.node, state: placed.state, hr: round1(hr), rmssd: round1(rmssd), steps: stepCount, sleep_only_state: sleepOnly });
  }

  const newest = [...bio].reverse().find((d) => (d.bpm ?? 0) > 0);
  return {
    as_of: isoWithOffset(now, offset),
    rows,
    reading_age_minutes: newest ? Math.max(0, Math.round((now - newest.timestamp) / 60_000)) : null,
    tz_offset_mins: offset,
    age,
    hr_moderate: line == null ? null : Math.round(line * 10) / 10,
  };
}

// A person's rows are reused for two minutes, so opening a page twice or loading a team
// board does not repeat every request.
const cache = new Map<string, { at: number; value: Promise<BuiltTimeline> }>();
const CACHE_MS = 120_000;

export function cachedTimeline(cacheKey: string, auth: SbAuth, map: MapFile, days: number, age: number | null = null): Promise<BuiltTimeline> {
  const key = `${cacheKey}:${days}:${age ?? "-"}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = buildTimeline(auth, map, days, Date.now(), age);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  if (cache.size > 200) for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
  return value;
}
