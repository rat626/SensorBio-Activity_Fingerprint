import { describe, expect, it } from "vitest";
import { circleNote, clockTime, curveAt, hasFit, hoursIntoBodyDay, riskyHours, sleepiness, sleepinessSentence, sleepinessShort, kssText, twilight, usualRisk } from "@/lib/circadian";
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

describe("predicted sleepiness", () => {
  it("reads the engine's value and says it in plain words", () => {
    const p = sleepiness(row("2026-12-01T22:00:00-06:00", { fatigue_risk: 1.057, kss: 7.4 }))!;
    expect(p).toEqual({ kss: 7.4, risk: 1.057, severe: true });
    expect(sleepinessShort(p)).toBe("Predicted sleepiness 7.4 of 9");
    expect(sleepinessSentence(p)).toBe("Predicted sleepiness 7.4 of 9 (Karolinska Sleepiness Scale). 7 or more is severe sleepiness.");
  });
  it("falls back to the rescaled value, and never shows 7.0 for an hour that is not flagged", () => {
    const p = sleepiness(row("2026-12-01T14:00:00-06:00", { fatigue_risk: 0.5 }))!;
    expect(p).toMatchObject({ kss: 3.5, severe: false });
    expect(kssText(6.97)).toBe("6.9");
    expect(kssText(7)).toBe("7.0");
    expect(sleepiness(row("2026-12-01T14:00:00-06:00", { fatigue_risk: 1, kss: 7 }))!.severe).toBe(true);
  });
  it("gives nothing when the engine wrote no value", () => {
    expect(sleepiness(row("2026-12-01T03:00:00-06:00", { state: "asleep", fatigue_risk: null }))).toBeNull();
    expect(sleepiness(row("2026-12-01T09:00:00-06:00", { fatigue_risk: null, kss: null }))).toBeNull();
    expect(sleepiness(undefined)).toBeNull();
  });
  it("averages the value by clock hour and flags event hours at or past the line", () => {
    const usual = usualRisk([
      row("2026-12-01T22:00:00-06:00", { fatigue_risk: 1.3 }),
      row("2026-12-02T22:00:00-06:00", { fatigue_risk: 0.9 }),
      row("2026-12-02T23:00:00-06:00", { fatigue_risk: 1.0 }),
      row("2026-12-02T03:00:00-06:00", { state: "asleep", fatigue_risk: null }),
    ]);
    expect(usual[22]).toBeCloseTo(1.1);
    expect(usual[23]).toBe(1);
    expect(usual[3]).toBeNull();
    // 9:30 PM to 11:30 PM covers hours 21, 22 and 23; 22 is past the line and 23 is exactly on it.
    expect(riskyHours(21 * 60 + 30, 23 * 60 + 30, usual)).toEqual([22, 23]);
    expect(riskyHours(21 * 60, 22 * 60, usual)).toEqual([]);
  });
});

describe("circleNote", () => {
  it("explains a Fatigued hour whose own value is under the line or missing", () => {
    const low = circleNote(row("2026-12-03T19:00:00-06:00", { state: "fatigued", kss: 3.8, fatigue_risk: 0.543 }), 7.08);
    expect(low).toContain("averages a predicted sleepiness of 7.1 of 9");
    expect(low).toContain("This hour on its own is 3.8.");
    const none = circleNote(row("2026-12-01T01:00:00-06:00", { state: "fatigued", kss: null, fatigue_risk: null }), 7.08);
    expect(none).toContain("no predicted sleepiness of its own");
  });
  it("says nothing when the hour itself is at the line, or is not Fatigued", () => {
    expect(circleNote(row("2026-12-04T03:00:00-06:00", { state: "fatigued", kss: 8.75, fatigue_risk: 1.25 }), 7.08)).toBeNull();
    expect(circleNote(row("2026-12-04T15:00:00-06:00", { state: "recovering", kss: 3.8, fatigue_risk: 0.543 }), 5)).toBeNull();
    expect(circleNote(undefined, 7.08)).toBeNull();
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
