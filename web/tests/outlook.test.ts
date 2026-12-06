// "What is likely next": the counts behind the lead sentence, the alertness model carried forward,
// the calendar risk for the hours ahead, and the team board flag.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aboutHour, attentionRank, BEDTIME_WINDOW_HOURS, ageWords, describeOutlook, effectiveNote, sleepyOutlook, dayPart, heroVerdict, isStaleAge, STALE_MINUTES, expectTired, firstRisky, headsUp, headsUpText, isTired, riskAhead, riskForDay, tiredWithin, windowDays } from "@/lib/outlook";
import type { TimelineRow } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
/** One row at an hour of a December 2026 day. */
const row = (day: number, hour: number, state: string, extra: Partial<TimelineRow> = {}): TimelineRow => ({ t: `2026-12-${pad(day)}T${pad(hour)}:00:00-06:00`, node: null, state, ...extra });
/** A day of rows from a 24-letter string: s asleep, r rested, a active, c recovering, f fatigued, "." no reading. */
const KEY: Record<string, string> = { s: "asleep", r: "rested", a: "active", c: "recovering", f: "fatigued" };
const dayRows = (day: number, pattern: string) => [...pattern].flatMap((ch, h) => (KEY[ch] ? [row(day, h, KEY[ch])] : []));
/** A waking row carrying the alertness model's values the way the engine writes them. */
const kssOf = (alertness: number) => Math.min(9, Math.max(1, 10.6 - 0.6 * alertness));
const awake = (day: number, hour: number, state: string, alertness: number): TimelineRow =>
  row(day, hour, state, { alertness, kss: kssOf(alertness), fatigue_risk: kssOf(alertness) / 7 });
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
    expect(isTired({ state: "recovering", fatigue_risk: 1.0 })).toBe(true); // predicted sleepiness of exactly 7
    expect(isTired({ state: "recovering", fatigue_risk: 0.99 })).toBe(false);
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

  it("carries the three-process model forward while awake", () => {
    // Alertness 6.3 in the hour from 8 PM: predicted sleepiness 6.82, just under the line.
    const now = awake(5, 20, "rested", 6.3);
    const steps = riskAhead(now, 12)!;
    expect(steps).toHaveLength(12);
    expect(steps[0]).toMatchObject({ lag: 1, hour: 21 });
    // The same step written out from the published equations, at the middle of each hour.
    const C = (t: number) => 2.5 * Math.cos((2 * Math.PI * (t - 16.8)) / 24);
    const U = (t: number) => -0.5 + 0.5 * Math.cos((2 * Math.PI * (t - 19.8)) / 12);
    const s0 = 6.3 - C(20.5) - U(20.5);
    const s1 = 2.4 + (s0 - 2.4) * Math.exp(-0.0353);
    const kss1 = 10.6 - 0.6 * (s1 + C(21.5) + U(21.5));
    expect(kss1).toBeGreaterThan(7.2);
    expect(steps[0].kss).toBeCloseTo(kss1, 9);
    expect(steps[0].risk).toBeCloseTo(kss1 / 7, 9);
    expect(firstRisky(steps)).toMatchObject({ lag: 1, hour: 21 });
    // Sleepiness is kept inside the scale however long the person stays up.
    expect(Math.max(...riskAhead(now, 40)!.map((x) => x.kss))).toBeLessThanOrEqual(9);
    expect(riskAhead(now, 12, (h) => h === 23)).toHaveLength(2);
    expect(riskAhead(row(5, 14, "asleep", { alertness: 9 }), 3)).toBeNull();
    // An hour with no model value (asleep, or before a first recorded sleep) cannot be carried forward.
    expect(riskAhead(row(5, 14, "rested", { fatigue_risk: null, kss: null, alertness: null }), 3)).toBeNull();
    expect(riskAhead(row(5, 14, "rested", { fatigue_risk: 0.4 }), 3)).toBeNull();
    expect(firstRisky(null)).toBeNull();
  });

  it("matches the engine's own next hour on the real data", () => {
    const timeline = JSON.parse(readFileSync("public/data/timeline.json", "utf8")) as Record<string, TimelineRow[]>;
    const gaps: number[] = [];
    for (const rows of Object.values(timeline)) {
      for (let i = 0; i + 1 < rows.length; i++) {
        const [a, b] = [rows[i], rows[i + 1]];
        if (a.alertness == null || b.kss == null || Date.parse(b.t) - Date.parse(a.t) !== 3_600_000) continue;
        gaps.push(Math.abs(riskAhead(a, 1)![0].kss - b.kss));
      }
    }
    if (gaps.length === 0) return; // a data file from before the alertness model
    gaps.sort((x, y) => x - y);
    expect(gaps.length).toBeGreaterThan(100);
    // Both sides are rounded to two decimals in the file.
    expect(gaps[Math.floor(gaps.length * 0.95)]).toBeLessThan(0.03);
  });

  it("gives the calendar recorded values for past hours, the model for the hours ahead, then the usual value", () => {
    const rows = [awake(5, 12, "rested", 12), awake(5, 13, "rested", 11.5)];
    const usual = Array(24).fill(0.33);
    const today = riskForDay("2026-12-05", rows, usual, 4);
    expect(today[12]).toBeCloseTo(kssOf(12) / 7, 9);
    expect(today[13]).toBeCloseTo(kssOf(11.5) / 7, 9);
    expect(today[3]).toBeNull(); // earlier today with no reading stays empty
    expect(today[14]).toBeCloseTo(riskAhead(rows[1], 1)![0].risk, 9);
    expect(today[17]).toBeCloseTo(riskAhead(rows[1], 4)![3].risk, 9);
    expect(today[18]).toBe(0.33); // past the reach of the model
    expect(riskForDay("2026-12-06", rows, usual, 4)[9]).toBe(0.33);
    expect(riskForDay("2026-12-04", rows, usual, 4)[14]).toBeNull();
    // Late evening: the model runs past midnight into the next day.
    const late = [awake(5, 22, "rested", 7)];
    expect(riskForDay("2026-12-06", late, usual, 4)[1]).toBeCloseTo(riskAhead(late[0], 3)![2].risk, 9);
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

  it("says when the model reaches severe sleepiness soon, and plans around it when that is later", () => {
    const soon = [...history, awake(4, 20, "rested", 6.3)];
    const o = describeOutlook({ ...base, rows: soon, current: "rested" })!;
    expect(o.verdict).toBe("soon");
    expect(o.headline).toMatch(/^You are Rested now\. If you stay awake, a tired stretch is likely from about 9:00 PM, an hour from now\.$/);
    expect(o.advice).toBe("Do what needs full attention before 9:00 PM, or take a break first.");
    expect(o.evidence.join(" ")).toMatch(/predicted sleepiness reaches 7 of 9 \(severe\) around 9:00 PM \(7\.\d then, 6\.8 now\)/);

    const later = [...history, awake(4, 12, "rested", 12)];
    const calm = describeOutlook({ ...base, rows: later, current: "rested", usual: Array(24).fill("asleep") })!;
    expect(calm.verdict).toBe("clear");
    expect(calm.headline).toBe("You are Rested now. No tired stretch is flagged for the next 3 hours.");
    expect(calm.evidence[0]).toMatch(/^None of your \d+ past Rested /);
    expect(calm.advice).toMatch(/^Plan to finish what needs full attention before about \d+:00 [AP]M\.$/);
    expect(calm.evidence.join(" ")).toMatch(/after your usual bedtime/);
  });

  it("is plain about being Fatigued, at high risk, asleep, or short of history", () => {
    expect(describeOutlook({ ...base, rows: [...history, row(4, 22, "fatigued")], current: "fatigued" })).toMatchObject({ verdict: "now", headline: "You are Fatigued now." });
    const risky = describeOutlook({ ...base, rows: [...history, awake(4, 5, "rested", 4)], current: "rested" })!;
    expect(risky.verdict).toBe("now");
    expect(risky.headline).toBe("You are Rested now, but predicted sleepiness is already 8.2 of 9 (7 or more is severe).");
    expect(describeOutlook({ ...base, rows: [row(4, 3, "asleep")], current: "asleep" })).toMatchObject({ verdict: "asleep", advice: null });
    const fresh = describeOutlook({ ...base, rows: [row(4, 9, "rested")], current: "rested" })!;
    expect(fresh.verdict).toBe("clear");
    expect(fresh.headline).toMatch(/not enough history yet/);
    expect(describeOutlook({ ...base, rows: [], current: "rested" })).toBeNull();
  });

  it("says 'last seen' for an old reading and claims nothing about now", () => {
    expect(isStaleAge(STALE_MINUTES - 1)).toBe(false);
    expect(isStaleAge(STALE_MINUTES)).toBe(true);
    expect(isStaleAge(600, true)).toBe(false);
    expect(isStaleAge(null)).toBe(false);
    expect(ageWords(45)).toBe("45 min");
    expect(ageWords(420)).toBe("7 h");

    const rows = [...history, awake(4, 5, "rested", 4)];
    const old = describeOutlook({ ...base, me: false, rows, current: "rested", ageMinutes: 420, snapshot: true })!;
    expect(old.verdict).toBe("stale");
    expect(old.headline).toBe(
      "Last seen at 5:00 AM, 7 h before this snapshot: Participant G was Rested, with predicted sleepiness of 8.2 of 9 (7 or more is severe). The band has not synced since, so nothing is said about now.",
    );
    expect(old.headline).not.toMatch(/ is Rested now/);
    expect(old.fromHour).toBeNull();
    // The same reading, fresh, does speak about now.
    expect(describeOutlook({ ...base, me: false, rows, current: "rested", ageMinutes: 30 })!.verdict).toBe("now");
    // A live reading is never old.
    expect(describeOutlook({ ...base, rows, current: "rested", ageMinutes: 600, live: true })!.verdict).toBe("now");
    const mine = describeOutlook({ ...base, rows: [...history, row(4, 9, "rested")], current: "rested", ageMinutes: 200 })!;
    expect(mine.headline).toMatch(/^Last seen at 9:00 AM, 3 h ago: You were Rested\./);
    expect(mine.advice).toMatch(/sync/);
  });

  it("gives one verdict that joins the state with predicted sleepiness", () => {
    const v = (o: Partial<Parameters<typeof heroVerdict>[0]>) => heroVerdict({ state: "rested", label: "Rested", kss: 3.44, severe: false, hoursAwake: 5, stale: false, ...o });
    expect(v({})).toEqual({ text: "Rested. Predicted sleepiness is 3.4 of 9, under the severe line of 7.", tone: "calm" });
    expect(v({ kss: 7.68, severe: true, hoursAwake: 20 })).toEqual({
      text: "Rested by heart readings, but predicted sleepiness is severe: 7.7 of 9 after 20 h awake. Treat this as tired, not rested.",
      tone: "alert",
    });
    expect(v({ kss: 7.68, severe: true, hoursAwake: 20, stale: true }).text).toBe(
      "Rested by heart readings, but predicted sleepiness was severe at the last reading: 7.7 of 9 after 20 h awake. Treat this as tired, not rested.",
    );
    expect(v({ state: "fatigued", label: "Fatigued", kss: 7.9, severe: true }).tone).toBe("alert");
    expect(v({ state: "recovering", label: "Recovering", kss: 4.66 }).tone).toBe("warn");
    expect(v({ state: "asleep", label: "Asleep", kss: null }).text).toBe("Asleep.");
    expect(v({ kss: null }).text).toMatch(/No predicted sleepiness/);
  });

  it("tells the team board when severe sleepiness is expected, only when that is before the usual bedtime", () => {
    const now = sleepyOutlook([...history, awake(4, 5, "rested", 4)], "rested", 10)!;
    expect(now).toMatchObject({ rank: 0, words: "Severe sleepiness now", tone: "alert" });
    const soon = sleepyOutlook([...history, awake(4, 20, "rested", 6.3)], "rested", 10)!;
    expect(soon.words).toMatch(/^Tired from about (9|10|11) PM$/);
    expect(soon.tone).toBe("warn");
    // With no known bedtime the time is still given.
    const later = sleepyOutlook([...history, awake(4, 12, "rested", 12)], "rested", 10)!;
    expect(later.words).toMatch(/^Tired from about \d+ (AM|PM)$/);
    expect(later.rank).toBeGreaterThan(soon.rank);
    expect(soon.rank).toBeGreaterThan(now.rank);
    // The same crossing at or after the usual bedtime says nothing, and sorts below the people it does speak of.
    const crossHour = (12 + later.rank) % 24;
    const at = (bed: number) => sleepyOutlook([...history, awake(4, 12, "rested", 12)], "rested", 10, false, bed % 24)!;
    expect(at(crossHour).words).toBe("");
    expect(at(crossHour).rank).toBeGreaterThan(later.rank);
    // Within 2 hours before the usual bedtime it is ordinary bedtime sleepiness, so nothing is said either.
    expect(BEDTIME_WINDOW_HOURS).toBe(2);
    expect(at(crossHour + 1).words).toBe("");
    expect(at(crossHour + 2).words).toBe("");
    // More than 2 hours before the usual bedtime, the time is given.
    expect(at(crossHour + 3).words).toBe(later.words);
    // An old reading is never carried forward.
    const old = sleepyOutlook([...history, awake(4, 5, "rested", 4)], "rested", 420)!;
    expect(old).toMatchObject({ words: "Last seen 5 AM, likely tired", likelyTired: true });
    expect(sleepyOutlook([...history, awake(4, 8, "rested", 12)], "rested", 240)!.words).toBe("Last seen 8 AM");
    expect(sleepyOutlook([row(4, 3, "asleep")], "asleep", 10)!.words).toBe("Asleep");
    expect(sleepyOutlook([row(4, 9, "rested")], "rested", 10)!.words).toBe("No forecast yet");
    expect(sleepyOutlook([], "rested", 10)).toBeNull();
    for (const o of [now, soon, later]) expect(o.words).not.toMatch(/\d\.\d/);
    // Board order: tired now or soon first, then Recovering (load 1) before Rested (load 3), old readings last.
    const order = [attentionRank(old, 3), attentionRank(now, 3), attentionRank(soon, 3), attentionRank(at(crossHour), 1), attentionRank(later, 3), attentionRank(null, 3)];
    expect(order[1]).toBeLessThan(order[0]); // severe now before "last seen, likely tired"
    expect(order[0]).toBeLessThan(order[2]);
    expect(order[2]).toBeLessThan(order[3]);
    expect(order[3]).toBeLessThan(order[4]); // Recovering with nothing said before Rested with a distant time
    expect(order[4]).toBeLessThan(order[5]);
    expect(aboutHour(0)).toBe("12 AM");
    expect(aboutHour(21)).toBe("9 PM");
  });

  it("explains a Fatigued reading whose own hours are under the line", () => {
    expect(effectiveNote("fatigued", 13.7)).toBe(
      "This reading's own effective hours awake are 13.7, under the 15.84 line; it is labelled Fatigued because its heart rate and HRV sit closest to the Fatigued group.",
    );
    expect(effectiveNote("fatigued", 17.9)).toBeNull();
    expect(effectiveNote("fatigued", null)).toBeNull();
    expect(effectiveNote("rested", 3)).toBeNull();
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

  it("flags severe predicted sleepiness now and within 3 hours, and stays quiet for asleep or Fatigued", () => {
    expect(headsUp([awake(4, 5, "rested", 4)], "rested")).toEqual({ kind: "now" });
    const soon = headsUp([awake(4, 20, "rested", 6.3)], "rested")!;
    expect(soon).toEqual({ kind: "model", lag: 1, hour: 21 });
    expect(headsUpText(soon).flag).toBe("Tired stretch likely by 9p");
    expect(headsUpText({ kind: "now" }).flag).toBe("High predicted sleepiness now");
    expect(headsUpText({ kind: "now" }, 3, true).flag).toBe("High predicted sleepiness at last reading");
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
