// A small .ics reader that runs in the browser. It covers what Apple, Google and Outlook
// calendar exports use: timed and all-day events, time zones, and daily, weekly, monthly
// and yearly repeats. Everything is turned into Central wall time to match the contract.

import type { StateKey } from "./types";

export const SITE_TZ = "America/Chicago";

export interface DT {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  kind: "utc" | "tz" | "floating" | "date";
  tz?: string;
}

export interface IcsEvent {
  summary: string;
  start: DT;
  end: DT | null;
  durationMin: number | null;
  rrule: Record<string, string> | null;
  exdates: DT[];
}

/** One event on one Central day. Events that cross midnight become one piece per day. */
export interface Occurrence {
  id: string;
  summary: string;
  day: string;
  startMin: number;
  endMin: number;
  allDay: boolean;
}

const WINDOWS_ZONES: Record<string, string> = {
  "Central Standard Time": "America/Chicago",
  "Eastern Standard Time": "America/New_York",
  "Mountain Standard Time": "America/Denver",
  "Pacific Standard Time": "America/Los_Angeles",
  "GMT Standard Time": "Europe/London",
  "India Standard Time": "Asia/Kolkata",
  UTC: "UTC",
};

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();
function formatter(tz: string): Intl.DateTimeFormat | null {
  if (!fmtCache.has(tz)) {
    let f: Intl.DateTimeFormat | null = null;
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch {
      f = null;
    }
    fmtCache.set(tz, f);
  }
  return fmtCache.get(tz) ?? null;
}

function resolveZone(tz: string | undefined): string {
  if (!tz) return SITE_TZ;
  const clean = tz.replace(/^"|"$/g, "");
  if (formatter(clean)) return clean;
  if (WINDOWS_ZONES[clean]) return WINDOWS_ZONES[clean];
  return SITE_TZ;
}

/** Wall-clock parts of an instant in a zone. */
export function partsIn(ms: number, tz: string) {
  const f = formatter(tz) ?? formatter("UTC")!;
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(ms))) if (part.type !== "literal") p[part.type] = Number(part.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, mi: p.minute };
}

/** The instant at which a zone's wall clock shows the given time. */
export function zonedToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = partsIn(guess, tz);
    guess -= Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - wall;
  }
  return guess;
}

function toInstant(dt: DT): number {
  if (dt.kind === "utc") return Date.UTC(dt.y, dt.m - 1, dt.d, dt.h, dt.mi);
  return zonedToUtc(dt.y, dt.m, dt.d, dt.h, dt.mi, dt.kind === "tz" ? resolveZone(dt.tz) : SITE_TZ);
}

function parseDT(value: string, params: Record<string, string>): DT | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const base = { y: +m[1], m: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0 };
  if (!m[4] || params.VALUE === "DATE") return { ...base, h: 0, mi: 0, kind: "date" };
  if (m[7]) return { ...base, kind: "utc" };
  if (params.TZID) return { ...base, kind: "tz", tz: params.TZID };
  return { ...base, kind: "floating" };
}

function parseDuration(value: string): number | null {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m) return null;
  return (+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * 1440 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0);
}

const unescapeText = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

export function parseIcs(text: string): IcsEvent[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events: IcsEvent[] = [];
  let cur: Partial<IcsEvent> & { cancelled?: boolean } | null = null;
  let nested = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = { summary: "", exdates: [], rrule: null, end: null, durationMin: null };
      nested = 0;
      continue;
    }
    if (!cur) continue;
    if (line.startsWith("BEGIN:")) {
      nested++;
      continue;
    }
    if (line.startsWith("END:") && line !== "END:VEVENT") {
      nested = Math.max(0, nested - 1);
      continue;
    }
    if (line === "END:VEVENT") {
      if (cur.start && !cur.cancelled) events.push(cur as IcsEvent);
      cur = null;
      continue;
    }
    if (nested > 0) continue; // alarms and other nested blocks
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [name, ...paramParts] = line.slice(0, colon).split(";");
    const value = line.slice(colon + 1);
    const params: Record<string, string> = {};
    for (const p of paramParts) {
      const eq = p.indexOf("=");
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1);
    }
    switch (name.toUpperCase()) {
      case "SUMMARY":
        cur.summary = unescapeText(value);
        break;
      case "DTSTART":
        cur.start = parseDT(value, params) ?? undefined;
        break;
      case "DTEND":
        cur.end = parseDT(value, params);
        break;
      case "DURATION":
        cur.durationMin = parseDuration(value);
        break;
      case "STATUS":
        cur.cancelled = value.trim().toUpperCase() === "CANCELLED";
        break;
      case "RRULE":
        cur.rrule = Object.fromEntries(value.split(";").map((kv) => kv.split("=") as [string, string]).filter((kv) => kv.length === 2));
        break;
      case "EXDATE":
        for (const v of value.split(",")) {
          const dt = parseDT(v, params);
          if (dt) cur.exdates!.push(dt);
        }
        break;
    }
  }
  return events;
}

const dayKey = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const dayNum = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const fromDayNum = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const WEEKDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Local start dates (as day numbers) of every repeat of an event that could touch the window. */
function repeatDays(ev: IcsEvent, fromDay: number, toDay: number): number[] {
  const first = dayNum(dayKey(ev.start.y, ev.start.m, ev.start.d));
  const r = ev.rrule;
  if (!r) return [first];
  const freq = (r.FREQ ?? "").toUpperCase();
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  let until = Infinity;
  if (r.UNTIL) {
    const u = parseDT(r.UNTIL, {});
    if (u) until = dayNum(dayKey(u.y, u.m, u.d));
  }
  const last = Math.min(until, toDay + 1);
  const out: number[] = [];
  let made = 0;
  const push = (n: number) => {
    made++;
    if (n >= fromDay - 1) out.push(n);
  };
  if (freq === "DAILY") {
    for (let n = first; n <= last && made < count; n += interval) push(n);
  } else if (freq === "WEEKLY") {
    const startWd = new Date(first * 86_400_000).getUTCDay();
    const wanted = r.BYDAY
      ? r.BYDAY.split(",").map((c) => WEEKDAY_CODES.indexOf(c.trim().slice(-2).toUpperCase())).filter((i) => i >= 0)
      : [startWd];
    const weekStart = first - startWd;
    for (let w = weekStart; w <= last && made < count; w += 7 * interval) {
      for (const wd of [...wanted].sort((a, b) => a - b)) {
        const n = w + wd;
        if (n < first || n > last || made >= count) continue;
        push(n);
      }
    }
  } else if (freq === "MONTHLY" || freq === "YEARLY") {
    const step = freq === "MONTHLY" ? interval : 12 * interval;
    for (let i = 0; made < count && i < 600; i++) {
      const date = new Date(Date.UTC(ev.start.y, ev.start.m - 1 + i * step, ev.start.d));
      if (date.getUTCDate() !== ev.start.d) continue; // months without that date are skipped
      const n = date.getTime() / 86_400_000;
      if (n > last) break;
      push(n);
    }
  } else {
    return [first];
  }
  return out;
}

/** Every piece of every event that falls on a Central day between fromDay and toDay, inclusive. */
export function expandEvents(events: IcsEvent[], fromDay: string, toDay: string): Occurrence[] {
  const lo = dayNum(fromDay);
  const hi = dayNum(toDay);
  const out: Occurrence[] = [];
  events.forEach((ev, index) => {
    const summary = ev.summary || "Untitled event";
    const skipped = new Set(ev.exdates.map((x) => dayKey(x.y, x.m, x.d)));
    const allDay = ev.start.kind === "date";
    let lengthMin: number;
    if (ev.end) lengthMin = allDay ? (dayNum(dayKey(ev.end.y, ev.end.m, ev.end.d)) - dayNum(dayKey(ev.start.y, ev.start.m, ev.start.d))) * 1440 : (toInstant(ev.end) - toInstant(ev.start)) / 60_000;
    else lengthMin = ev.durationMin ?? (allDay ? 1440 : 60);
    if (!(lengthMin > 0)) lengthMin = allDay ? 1440 : 30;

    for (const n of repeatDays(ev, lo, hi)) {
      const local = fromDayNum(n);
      if (skipped.has(local)) continue;
      const [y, m, d] = local.split("-").map(Number);
      if (allDay) {
        for (let k = 0; k < Math.max(1, Math.round(lengthMin / 1440)); k++) {
          if (n + k >= lo && n + k <= hi) out.push({ id: `${index}-${n + k}`, summary, day: fromDayNum(n + k), startMin: 0, endMin: 1440, allDay: true });
        }
        continue;
      }
      const startMs = toInstant({ ...ev.start, y, m, d });
      const endMs = startMs + lengthMin * 60_000;
      const s = partsIn(startMs, SITE_TZ);
      const e = partsIn(endMs, SITE_TZ);
      const sDay = dayNum(dayKey(s.y, s.m, s.d));
      const eDay = dayNum(dayKey(e.y, e.m, e.d));
      for (let dn = sDay; dn <= eDay; dn++) {
        const startMin = dn === sDay ? s.h * 60 + s.mi : 0;
        const endMin = dn === eDay ? e.h * 60 + e.mi : 1440;
        if (endMin <= startMin || dn < lo || dn > hi) continue;
        out.push({ id: `${index}-${n}-${dn}`, summary, day: fromDayNum(dn), startMin, endMin, allDay: false });
      }
    }
  });
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.startMin - b.startMin || a.summary.localeCompare(b.summary));
}

/** Hours of an event in which the person is usually Fatigued. All-day events are never flagged. */
export function fatiguedHours(occ: Occurrence, usual: (StateKey | null)[]): number[] {
  if (occ.allDay) return [];
  const hours: number[] = [];
  for (let h = Math.floor(occ.startMin / 60); h * 60 < occ.endMin && h < 24; h++) if (usual[h] === "fatigued") hours.push(h);
  return hours;
}

/** Puts overlapping events on separate rows. Returns the row of each event, in order. */
export function assignLanes(occs: Occurrence[]): number[] {
  const laneEnds: number[] = [];
  return occs.map((o) => {
    let lane = laneEnds.findIndex((end) => end <= o.startMin);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = o.endMin;
    return lane;
  });
}
