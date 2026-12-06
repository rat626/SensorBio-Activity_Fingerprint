// "What is likely next": the counts behind the lead sentence, the formula carried forward,
// the calendar risk for the hours ahead, and the team board flag.

import { describe, expect, it } from "vitest";
import { describeOutlook, dayPart, expectTired, firstRisky, headsUp, headsUpText, isTired, riskAhead, riskForDay, tiredWithin, windowDays } from "@/lib/outlook";
import type { TimelineRow } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
/** One row at an hour of a December 2026 day. */
const row = (day: number, hour: number, state: string, extra: Partial<TimelineRow> = {}): TimelineRow => ({ t: `2026-12-${pad(day)}T${pad(hour)}:00:00-06:00`, node: null, state, ...extra });
/** A day of rows from a 24-letter string: s asleep, r rested, a active, c recovering, f fatigued, "." no reading. */
const KEY: Record<string, string> = { s: "asleep", r: "rested", a: "active", c: "recovering", f: "fatigued" };
const dayRows = (day: number, pattern: string) => [...pattern].flatMap((ch, h) => (KEY[ch] ? [row(day, h, KEY[ch])] : []));
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

//                 0         1         2
//                 012345678901234567890123
const EVENINGS = "sssssssrrrrrrrrrrraaacff"; // active 6 to 8 PM, fatigued 10 and 11 PM
const QUIET =    "sssssssrrrrrrrrrrrrrrrrs";

describe("the pieces", () => {
  it("splits the day and knows a tired hour", () => {
    expect([4, 5, 11, 12, 16, 17, 21, 22, 0].map(dayPart)).toEqual(["night", "morning", "morning", "afternoon", "afternoon", "evening", "evening", "night", "night"]);
    expect(isTired({ state: "fatigued" })).toBe(true);
    expect(isTired({ state: "rested", fatigue_risk: 1.01 })).toBe(true);
    expect(isTired({ state: "recovering", fatigue_risk: 1.0 })).toBe(false);
    expect(isTired({ state: "rested", fatigue_risk: null })).toBe(false);
  });

  it("counts a past hour only when the next 3 hours were all recorded", () => {
    const rows = [...dayRows(1, EVENINGS), ...dayRows(2, EVENINGS)];
    // Active at 6, 7, 8 PM. Fatigued at 10 and 11 PM: within 3 h of 7 PM and 8 PM, not of 6 PM.
    expect(tiredWithin(rows, "active")).toEqual({ hits: 4, n: 6 });
    expect(tiredWithin(rows, "active", 3, "evening")).toEqual({ hits: 4, n: 6 });
    expect(tiredWithin(rows, "active", 3, "morning")).toEqual({ hits: 0, n: 0 });
    // The band was off at 9 PM on day 3: none of that evening's Active hours can be counted.
    const gap = dayRows(3, "sssssssrrrrrrrrrrraaa.ff");
    expect(tiredWithin(gap, "active")).toEqual({ hits: 0, n: 0 });
    // The newest hours have nothing after them yet, so they are not counted either.
    expect(tiredWithin(dayRows(4, "sssssssrrrrrrrrrrraaa"), "active")).toEqual({ hits: 0, n: 0 });
  });

  it("uses the person's own hours at this time of day first, then any time, then the group", () => {
    const own = [1, 2, 3].flatMap((d) => dayRows(d, EVENINGS));
    const sameTime = expectTired(own, [], "active", 19);
    expect(sameTime).toMatchObject({ basis: "own", samePart: true, hits: 6, n: 9, likely: true });
    // Rested in the evening has never been seen, so every time of day is counted, and it is never called likely.
    const anyTime = expectTired(own, [], "rested", 19);
    expect(anyTime).toMatchObject({ basis: "own", samePart: false, likely: false });
    expect(anyTime.n).toBeGreaterThanOrEqual(5);
    // Under a day of waking data: the group's hours are used and labelled.
    const short = dayRows(5, "sssssssrrrrrrrrrrraa");
    const group = [own, own];
    expect(expectTired(short, group, "active", 19)).toMatchObject({ basis: "group", samePart: true, hits: 12, n: 18, likely: true });
    // No group and too little data: the small own count is reported, never as likely.
    expect(expectTired(short, [], "active", 19)).toMatchObject({ basis: "own", likely: false });
  });

  it("carries the engine's risk formula forward while awake", () => {
    // Sleep pressure 0.5, body clock 12 h after the heart-rate low (clock term -0.5): risk 0.
    const now = row(5, 14, "rested", { fatigue_risk: 0, clock_cos: -1, body_clock: 12 });
    const steps = riskAhead(now, 12)!;
    expect(steps).toHaveLength(12);
    expect(steps[0]).toMatchObject({ lag: 1, hour: 15 });
    expect(steps[0].risk).toBeCloseTo(0.5 + 1 / 15.84 + 0.5 * Math.cos((2 * Math.PI * 13) / 24), 6);
    // Twelve hours on the body clock is back at its low: pressure 0.5 + 12/15.84, clock term +0.5.
    expect(steps[11].risk).toBeCloseTo(0.5 + 12 / 15.84 + 0.5, 6);
    expect(steps[11].hour).toBe(2);
    const first = firstRisky(steps)!;
    expect(first.risk).toBeGreaterThan(1);
    expect(steps[first.lag - 2].risk).toBeLessThanOrEqual(1);
    expect(riskAhead(now, 12, (h) => h === 17)).toHaveLength(2);
    expect(riskAhead(row(5, 14, "asleep", { fatigue_risk: 0, clock_cos: -1, body_clock: 12 }), 3)).toBeNull();
    expect(riskAhead(row(5, 14, "rested", { fatigue_risk: 0.4 }), 3)).toBeNull();
    expect(firstRisky(null)).toBeNull();
  });

  it("gives the calendar recorded risk for past hours, the formula for the hours ahead, then the usual risk", () => {
    const rows = [row(5, 12, "rested", { fatigue_risk: 0.2, clock_cos: -1, body_clock: 12 }), row(5, 13, "rested", { fatigue_risk: 0.8, clock_cos: -1, body_clock: 12 })];
    const usual = Array(24).fill(0.33);
    const today = riskForDay("2026-12-05", rows, usual, 4);
    expect(today[12]).toBe(0.2);
    expect(today[13]).toBe(0.8);
    expect(today[3]).toBeNull(); // earlier today with no reading stays empty
    expect(today[14]).toBeCloseTo(riskAhead(rows[1], 1)![0].risk, 6);
    expect(today[17]).toBeCloseTo(riskAhead(rows[1], 4)![3].risk, 6);
    expect(today[18]).toBe(0.33); // past the reach of the formula
    expect(riskForDay("2026-12-06", rows, usual, 4)[9]).toBe(0.33);
    expect(riskForDay("2026-12-04", rows, usual, 4)[14]).toBeNull();
    // Late evening: the formula runs past midnight into the next day.
    const late = [row(5, 22, "rested", { fatigue_risk: 0.9, clock_cos: 0, body_clock: 18 })];
    expect(riskForDay("2026-12-06", late, usual, 4)[1]).toBeCloseTo(riskAhead(late[0], 3)![2].risk, 6);
  });

  it("counts on how many days a window held a strained hour", () => {
    const rows = [...dayRows(1, EVENINGS), ...dayRows(2, QUIET), ...dayRows(3, EVENINGS)];
    const strained = (r: TimelineRow) => r.state === "recovering" || r.state === "fatigued";
    expect(windowDays(rows, { start: 21, end: 0 }, strained)).toEqual({ days: 2, of: 3 });
    // A window past midnight belongs to the evening it started on.
    const night = [row(1, 23, "fatigued"), row(2, 0, "fatigued"), row(2, 23, "rested"), row(3, 0, "rested")];
    expect(windowDays(night, { start: 23, end: 1 }, strained)).toEqual({ days: 1, of: 2 });
  });
});

describe("the lead sentence", () => {
  const history = [1, 2, 3].flatMap((d) => dayRows(d, EVENINGS));
  const base = { me: true, name: "Participant G", group: [], groupName: "the sample team", label };

  it("warns from the person's own pattern, with the counts", () => {
    const rows = [...history, ...dayRows(4, "sssssssrrrrrrrrrrraa")];
    const o = describeOutlook({ ...base, rows, current: "active" })!;
    expect(o.verdict).toBe("likely");
    expect(o.headline).toBe("You are Active now. 6 of your 9 past Active evening hours were followed by a tired hour within 3 hours.");
    expect(o.advice).toMatch(/full attention/);
    const other = describeOutlook({ ...base, me: false, rows, current: "active" })!;
    expect(other.headline).toBe("Participant G is Active now. 6 of Participant G's 9 past Active evening hours were followed by a tired hour within 3 hours.");
  });

  it("says when the formula passes 1.0 soon, and plans around it when that is later", () => {
    const soon = [...history, row(4, 20, "rested", { fatigue_risk: 0.95, clock_cos: 0, body_clock: 18 })];
    const o = describeOutlook({ ...base, rows: soon, current: "rested" })!;
    expect(o.verdict).toBe("soon");
    expect(o.headline).toMatch(/^You are Rested now\. If you stay awake, a tired stretch is likely from about 9:00 PM, an hour from now\.$/);
    expect(o.advice).toBe("Do what needs full attention before 9:00 PM, or take a break first.");
    expect(o.evidence.join(" ")).toMatch(/passes 1\.0 around 9:00 PM/);

    const later = [...history, row(4, 12, "rested", { fatigue_risk: 0.1, clock_cos: -1, body_clock: 12 })];
    const calm = describeOutlook({ ...base, rows: later, current: "rested", usual: Array(24).fill("asleep") })!;
    expect(calm.verdict).toBe("clear");
    expect(calm.headline).toBe("You are Rested now. No tired stretch is flagged for the next 3 hours.");
    expect(calm.evidence[0]).toMatch(/^None of your \d+ past Rested /);
    expect(calm.advice).toMatch(/^Plan to finish what needs full attention before about \d+:00 [AP]M\.$/);
    expect(calm.evidence.join(" ")).toMatch(/after your usual bedtime/);
  });

  it("is plain about being Fatigued, at high risk, asleep, or short of history", () => {
    expect(describeOutlook({ ...base, rows: [...history, row(4, 22, "fatigued")], current: "fatigued" })).toMatchObject({ verdict: "now", headline: "You are Fatigued now." });
    const risky = describeOutlook({ ...base, rows: [...history, row(4, 5, "rested", { fatigue_risk: 1.56, clock_cos: 1, body_clock: 0 })], current: "rested" })!;
    expect(risky.verdict).toBe("now");
    expect(risky.headline).toBe("You are Rested now, but fatigue risk is already above the 1.0 line (1.56).");
    expect(describeOutlook({ ...base, rows: [row(4, 3, "asleep")], current: "asleep" })).toMatchObject({ verdict: "asleep", advice: null });
    const fresh = describeOutlook({ ...base, rows: [row(4, 9, "rested")], current: "rested" })!;
    expect(fresh.verdict).toBe("clear");
    expect(fresh.headline).toMatch(/not enough history yet/);
    expect(describeOutlook({ ...base, rows: [], current: "rested" })).toBeNull();
  });

  it("falls back to the group and says so", () => {
    const o = describeOutlook({ ...base, rows: dayRows(5, "sssssssrrrrrrrrrrraa"), group: [history, history], current: "active" })!;
    expect(o.verdict).toBe("likely");
    expect(o.headline).toBe("You are Active now. 12 of 18 past Active evening hours across the sample team were followed by a tired hour within 3 hours.");
  });
});

describe("the team board flag", () => {
  const history = [1, 2, 3].flatMap((d) => dayRows(d, EVENINGS));

  it("flags from the person's own pattern at this time of day only", () => {
    const h = headsUp([...history, ...dayRows(4, "sssssssrrrrrrrrrrraa")], "active")!;
    expect(h).toEqual({ kind: "pattern", hits: 6, n: 9, part: "evening" });
    expect(headsUpText(h)).toEqual({ flag: "Tired stretch likely", why: "In 6 of their 9 past evening hours in this state, a tired hour followed within 3 hours." });
    // Rested at noon was never followed by a tired hour.
    expect(headsUp([...history, ...dayRows(4, "sssssssrrrrrr")], "rested")).toBeNull();
    // Too little history of their own: no flag, even though a group pattern exists elsewhere.
    expect(headsUp(dayRows(5, "sssssssrrrrrrrrrrraa"), "active")).toBeNull();
  });

  it("flags high risk now and a formula crossing within 3 hours, and stays quiet for asleep or Fatigued", () => {
    expect(headsUp([row(4, 5, "rested", { fatigue_risk: 1.2, clock_cos: 1, body_clock: 0 })], "rested")).toEqual({ kind: "now" });
    const soon = headsUp([row(4, 20, "rested", { fatigue_risk: 0.95, clock_cos: 0, body_clock: 18 })], "rested")!;
    expect(soon).toEqual({ kind: "formula", lag: 1, hour: 21 });
    expect(headsUpText(soon).flag).toBe("Tired stretch likely by 9p");
    expect(headsUpText({ kind: "now" }).flag).toBe("High fatigue risk now");
    expect(headsUpText({ kind: "now" }, 3, true).flag).toBe("High fatigue risk at last reading");
    expect(headsUp([row(4, 22, "fatigued")], "fatigued")).toBeNull();
    expect(headsUp([row(4, 3, "asleep")], "asleep")).toBeNull();
    expect(headsUp([], "rested")).toBeNull();
  });

  it("never puts heart rate or HRV numbers in the words teammates see", () => {
    const rows = [...history.map((r) => ({ ...r, hr: 133, rmssd: 17 })), ...dayRows(4, "sssssssrrrrrrrrrrraa")];
    const text = JSON.stringify(headsUpText(headsUp(rows, "active")!));
    expect(text).not.toMatch(/133|17\b|bpm|HRV|heart rate/i);
  });
});
