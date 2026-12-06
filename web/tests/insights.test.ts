import { describe, expect, it } from "vitest";
import { bestWindow, hourProfile, sleepBlocks, sleepSummary, wakeClock, windowLabel } from "@/lib/insights";
import type { TimelineRow } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
/** One row per hour from `day` hour 0, taking states from the string: s asleep, r rested, a active, c recovering, f fatigued, . missing. */
function rowsFrom(startDay: number, codes: string): TimelineRow[] {
  const key: Record<string, string> = { s: "asleep", r: "rested", a: "active", c: "recovering", f: "fatigued" };
  const out: TimelineRow[] = [];
  [...codes].forEach((c, i) => {
    if (c === ".") return;
    const day = startDay + Math.floor(i / 24);
    out.push({ t: `2026-12-${pad(day)}T${pad(i % 24)}:00:00-06:00`, node: c === "s" ? null : "n1", state: key[c] });
  });
  return out;
}

const DAY1 = "sssssssrrraarrrrrrccccrr"; // strained 6 PM to 10 PM
const DAY2 = "ssssssssrraarrrrrrrcccff"; // strained 7 PM to midnight
const two = rowsFrom(1, DAY1 + DAY2);

describe("hourProfile", () => {
  it("counts states per hour of day across days", () => {
    const p = hourProfile(two);
    expect(p).toHaveLength(24);
    expect(p[0]).toMatchObject({ total: 2, strained: 0 });
    expect(p[0].counts.asleep).toBe(2);
    expect(p[7].counts).toEqual({ rested: 1, asleep: 1 });
    expect(p[19].strained).toBe(2);
    expect(p[23]).toMatchObject({ total: 2, strained: 1 });
  });
});

describe("bestWindow", () => {
  it("finds the most strained three hours", () => {
    const w = bestWindow(hourProfile(two), (p) => p.strained);
    expect(w).toMatchObject({ start: 19, end: 22, matches: 6, total: 6, share: 1 });
  });
  it("wraps past midnight", () => {
    const rows = rowsFrom(1, "ffsssssssrrrrrrrrrrrrrrf" + "ffsssssssrrrrrrrrrrrrrrf");
    const w = bestWindow(hourProfile(rows), (p) => p.strained);
    expect(w).toMatchObject({ start: 23, end: 2, share: 1 });
    expect(windowLabel(w!)).toBe("11 PM to 2 AM");
  });
  it("is null when nothing matches or data is too thin", () => {
    expect(bestWindow(hourProfile(rowsFrom(1, "rrrrrrrrrrrrrrrrrrrrrrrr".repeat(2))), (p) => p.strained)).toBeNull();
    expect(bestWindow(hourProfile(rowsFrom(1, DAY2)), (p) => p.strained)).toBeNull();
  });
});

describe("sleep", () => {
  it("joins asleep hours into blocks and tolerates one missing hour", () => {
    const blocks = sleepBlocks(rowsFrom(1, "sss.sssrrrrrrrssrrrrrrrr"));
    expect(blocks.map((b) => b.hours)).toEqual([6, 2]);
  });
  it("summarises main sleeps only", () => {
    const s = sleepSummary(two)!;
    expect(s.nights).toBe(2);
    expect(s.averageHours).toBe(7.5);
    expect(s.bedHour).toBe(0);
    expect([7, 8]).toContain(s.wakeHour);
  });
  it("is null with no main sleep", () => {
    expect(sleepSummary(rowsFrom(1, "rrrrssrrrr"))).toBeNull();
  });
});

describe("wakeClock", () => {
  it("counts hours since the last main sleep and adds the shortfall", () => {
    const c = wakeClock(rowsFrom(1, "ssssssrrrrrrrrrr"))!; // slept 6 h, newest row 3 PM
    expect(c).toMatchObject({ asleep: false, hoursAwake: 10, sleptHours: 6 });
    expect(c.shortfall).toBeCloseTo(2.16);
    expect(c.effective).toBeCloseTo(12.16);
  });
  it("reports asleep when the newest row is asleep", () => {
    expect(wakeClock(rowsFrom(1, "rrrssss"))).toMatchObject({ asleep: true, hoursAwake: 0 });
  });
  it("is null when the last sleep is too long ago or missing", () => {
    expect(wakeClock(rowsFrom(1, "rrrrrrrr"))).toBeNull();
    expect(wakeClock(rowsFrom(1, "ssss" + ".".repeat(40) + "r"))).toBeNull();
  });
});

describe("windowLabel", () => {
  it("names midnight and noon", () => {
    expect(windowLabel({ start: 21, end: 0 })).toBe("9 PM to midnight");
    expect(windowLabel({ start: 9, end: 12 })).toBe("9 AM to noon");
  });
});
