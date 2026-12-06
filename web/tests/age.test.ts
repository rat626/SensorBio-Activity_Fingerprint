import { describe, expect, it } from "vitest";
import { applyAge, ASSUMED_AGE, lineForAge, maxHeartRate, moderateLine, parseAge } from "@/lib/age";
import type { MapData, TimelineRow } from "@/lib/types";

const row = (hour: number, extra: Partial<TimelineRow>): TimelineRow => ({
  t: `2026-12-02T${String(hour).padStart(2, "0")}:00:00-06:00`,
  node: "n1",
  state: "rested",
  hr: 70,
  rmssd: 40,
  steps: 100,
  ...extra,
});

const map = {
  generated_at: "2026-12-05T12:00:00-06:00",
  states: [],
  edges: [],
  nodes: [
    { id: "n1", state: "rested", x: 0, y: 0, size: 3, means: { hr: 70, rmssd: 45, steps: 80 } },
    { id: "n2", state: "active", x: 1, y: 0, size: 3, means: { hr: 120, rmssd: 20, steps: 2500 } },
    { id: "n3", state: "recovering", x: 0, y: 1, size: 3, means: { hr: 95, rmssd: 22, steps: 150 } },
  ],
} as unknown as MapData;

describe("parseAge", () => {
  it("takes whole years from 18 to 100 and nothing else", () => {
    expect(parseAge(18)).toBe(18);
    expect(parseAge("45")).toBe(45);
    expect(parseAge(100)).toBe(100);
    for (const bad of [17, 101, 30.5, "", " ", "abc", null, undefined, NaN, -40, "1e3"]) expect(parseAge(bad)).toBeNull();
  });
});

describe("the Active heart-rate line", () => {
  it("follows Tanaka 2001 and 40% of heart rate reserve", () => {
    expect(maxHeartRate(25)).toBeCloseTo(190.5);
    expect(maxHeartRate(45)).toBeCloseTo(176.5);
    // The engine's value for a resting heart rate of 74.7 at age 25 (people.json, Participant E): 121.0.
    expect(moderateLine(74.7, ASSUMED_AGE)).toBeCloseTo(121.0, 1);
  });
  it("moves by 0.28 bpm per year whatever the resting heart rate", () => {
    for (const rest of [50, 62.9, 81.5]) {
      expect(lineForAge(moderateLine(rest, ASSUMED_AGE), 45)).toBeCloseTo(moderateLine(rest, 45), 6);
      expect(lineForAge(moderateLine(rest, ASSUMED_AGE), 18)).toBeCloseTo(moderateLine(rest, 18), 6);
    }
    expect(lineForAge(121, 45)).toBeCloseTo(115.4);
    expect(lineForAge(121, null)).toBe(121);
    expect(lineForAge(null, 45)).toBeNull();
  });
});

describe("applyAge", () => {
  const rows = [
    row(3, { state: "asleep", node: null, hr: 118 }),
    row(9, { hr: 80 }),
    row(15, { state: "recovering", node: "n3", hr: 117 }), // between the line at 45 (115.4) and at 25 (121)
    row(16, { state: "active", node: "n2", hr: 122, steps: 300 }), // Active by heart rate at 25
    row(17, { state: "active", node: "n2", hr: 100, steps: 2400 }), // Active by steps
    row(18, { state: "recovering", node: "n3", hr: null }),
  ];
  it("changes nothing at the assumed age", () => {
    const a = applyAge(rows, map, 121, ASSUMED_AGE);
    expect(a.rows).toBe(rows);
    expect(a.becameActive).toBe(0);
  });
  it("makes an hour Active when an older age lowers the line under its heart rate", () => {
    const a = applyAge(rows, map, 121, 45);
    expect(a.line).toBeCloseTo(115.4);
    expect(a.becameActive).toBe(1);
    expect(a.changed).toEqual(["2026-12-02T15:00:00-06:00"]);
    expect(a.rows[2].state).toBe("active");
    expect(a.rows[2].node).toBe("n2");
    // Asleep hours, hours under the line, hours without a reading and other fields are untouched.
    expect(a.rows[0]).toBe(rows[0]);
    expect(a.rows[1]).toBe(rows[1]);
    expect(a.rows[5]).toBe(rows[5]);
    expect(a.rows[2].hr).toBe(117);
    expect(rows[2].state).toBe("recovering");
  });
  it("counts, and leaves alone, heart-rate Active hours that a younger age no longer reaches", () => {
    const a = applyAge(rows, map, 121, 18);
    expect(a.line).toBeCloseTo(122.96);
    expect(a.becameActive).toBe(0);
    expect(a.leftActive).toBe(1);
    expect(a.rows).toBe(rows);
  });
});
