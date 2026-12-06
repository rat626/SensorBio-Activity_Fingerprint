import { describe, expect, it } from "vitest";
import { compareLines, hourGap, lowRank, phaseArcs, ringArc, ringPoint, RING } from "../lib/ring";

describe("24-hour ring", () => {
  it("puts midnight at the top and goes clockwise", () => {
    const [x0, y0] = ringPoint(0, 100);
    expect(x0).toBeCloseTo(RING.c);
    expect(y0).toBeCloseTo(RING.c - 100);
    const [x6, y6] = ringPoint(6, 100);
    expect(x6).toBeCloseTo(RING.c + 100);
    expect(y6).toBeCloseTo(RING.c);
    expect(ringPoint(24, 100)[1]).toBeCloseTo(y0);
  });

  it("draws short arcs, long arcs, arcs over midnight and the whole day", () => {
    expect(ringArc(0, 6, 100)).toMatch(/A 100 100 0 0 1 300\.00 200\.00$/);
    expect(ringArc(0, 18, 100)).toContain("0 1 1");
    expect(ringArc(22, 2, 100)).toContain("0 0 1");
    expect(ringArc(5, 5, 100).match(/A /g)).toHaveLength(2);
  });

  it("joins hours of the same usual state, across midnight too", () => {
    const usual = Array.from({ length: 24 }, (_, h) => (h < 7 || h >= 23 ? "asleep" : h < 18 ? "rested" : "recovering"));
    expect(phaseArcs(usual)).toEqual([
      { key: "asleep", from: 23, to: 7 },
      { key: "rested", from: 7, to: 18 },
      { key: "recovering", from: 18, to: 23 },
    ]);
    expect(phaseArcs(Array(24).fill("rested"))).toEqual([{ key: "rested", from: 0, to: 0 }]);
    const gaps = [null, "rested", "rested", null, ...Array(20).fill(null)];
    expect(phaseArcs(gaps)).toEqual([{ key: "rested", from: 1, to: 3 }]);
  });

  it("counts how many others have a later low point", () => {
    expect(lowRank(4, [3, 5, 6.5, 10])).toEqual({ later: 3, of: 4 });
  });

  it("measures the gap the short way round the clock", () => {
    expect(hourGap(23, 1)).toBe(2);
    expect(hourGap(1, 23)).toBe(-2);
    expect(hourGap(3, 10)).toBe(7);
  });

  it("writes the compare sentences from counts only", () => {
    const a = { name: "you are", poss: "Your", phi: 6.4, usual: [...Array(8).fill("asleep"), ...Array(16).fill("rested")] };
    const b = { name: "Participant B is", poss: "Participant B's", phi: 3.3, usual: [...Array(6).fill("asleep"), ...Array(14).fill("rested"), ...Array(4).fill("recovering")] };
    const lines = compareLines(a, b, (k) => k.charAt(0).toUpperCase() + k.slice(1));
    expect(lines[0]).toBe("Your heart rate is lowest around 6:24 AM and Participant B's around 3:18 AM, 3.1 hours earlier.");
    expect(lines[1]).toBe("The usual state differs in 6 of the 24 hours both have data for.");
    expect(lines[2]).toBe("At 8:00 PM: you are usually Rested, Participant B is usually Recovering.");
    expect(lines).toHaveLength(5);
  });
});
