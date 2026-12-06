import { describe, expect, it } from "vitest";
import { clockTime, curveAt, hasFit, hoursIntoBodyDay, riskParts, riskSentence, riskyHours, twilight, usualRisk } from "@/lib/circadian";
import type { TimelineRow } from "@/lib/types";

const fit = { phi: 4.98, baseline: 67.5, amp: 6.8, d: 0.004, source: "own" as const };
const row = (t: string, extra: Partial<TimelineRow>): TimelineRow => ({ t, node: null, state: "rested", ...extra });

describe("the fitted curve", () => {
  it("is lowest at the heart-rate low and highest twelve hours later", () => {
    expect(curveAt(fit, 4.98)).toBeCloseTo(67.5 - 6.8);
    expect(curveAt(fit, 16.98)).toBeCloseTo(67.5 + 6.8);
    expect(curveAt(fit, 10.98)).toBeCloseTo(67.5);
  });
  it("counts hours into the body's day, wrapping past midnight", () => {
    expect(hoursIntoBodyDay(fit, 11.98)).toBeCloseTo(7);
    expect(hoursIntoBodyDay(fit, 2.98)).toBeCloseTo(22);
  });
  it("writes a decimal hour as a clock time", () => {
    expect(clockTime(4.98)).toBe("4:59 AM");
    expect(clockTime(0)).toBe("12:00 AM");
    expect(clockTime(13.5)).toBe("1:30 PM");
    expect(clockTime(23.999)).toBe("12:00 AM");
  });
  it("only accepts a fit with real numbers", () => {
    expect(hasFit(fit)).toBe(true);
    expect(hasFit(null)).toBe(false);
    expect(hasFit({ phi: NaN, baseline: 60, amp: 5 })).toBe(false);
  });
});

describe("fatigue risk", () => {
  it("splits the risk into sleep pressure and the body-clock term", () => {
    const p = riskParts(row("2026-12-01T22:00:00-06:00", { fatigue_risk: 1.2, clock_cos: 0.5 }))!;
    expect(p).toMatchObject({ risk: 1.2, clock: 0.25 });
    expect(p.pressure).toBeCloseTo(0.95);
    expect(riskSentence(p)).toBe("Sleep pressure 0.95 + body clock 0.25 = risk 1.20");
  });
  it("writes a negative body-clock term as a subtraction", () => {
    const p = riskParts(row("2026-12-01T14:00:00-06:00", { fatigue_risk: 0.6, clock_cos: -0.71 }))!;
    expect(riskSentence(p)).toBe("Sleep pressure 0.95 - body clock 0.35 = risk 0.60");
  });
  it("gives nothing when the engine wrote no risk", () => {
    expect(riskParts(row("2026-12-01T03:00:00-06:00", { state: "asleep", fatigue_risk: null }))).toBeNull();
    expect(riskParts(undefined)).toBeNull();
  });
  it("averages the risk by clock hour and flags event hours above the line", () => {
    const usual = usualRisk([
      row("2026-12-01T22:00:00-06:00", { fatigue_risk: 1.3 }),
      row("2026-12-02T22:00:00-06:00", { fatigue_risk: 0.9 }),
      row("2026-12-02T23:00:00-06:00", { fatigue_risk: 1.0 }),
      row("2026-12-02T03:00:00-06:00", { state: "asleep", fatigue_risk: null }),
    ]);
    expect(usual[22]).toBeCloseTo(1.1);
    expect(usual[23]).toBe(1);
    expect(usual[3]).toBeNull();
    // 9:30 PM to 11:30 PM covers hours 21, 22 and 23; only 22 is above 1.0 (23 is exactly on it).
    expect(riskyHours(21 * 60 + 30, 23 * 60 + 30, usual)).toEqual([22]);
  });
});

describe("twilight", () => {
  it("is a loop: hour 24 has the colour of hour 0", () => {
    expect(twilight(24)).toBe(twilight(0));
    expect(twilight(0)).toBe("rgb(226, 217, 226)");
    expect(twilight(12)).toBe("rgb(47, 20, 54)");
    expect(twilight(6)).not.toBe(twilight(18));
  });
});
