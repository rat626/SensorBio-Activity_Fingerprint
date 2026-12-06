import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { placeReading } from "@/lib/place";
import { usualStates } from "@/lib/states";
import { addDays, clockLabel, dayLabel, dayOf, hourLabel, hourOf } from "@/lib/time";
import type { MapData, NowData, Person, Timeline } from "@/lib/types";

const mock = <T,>(name: string): T => JSON.parse(readFileSync(new URL(`../public/data/mock/${name}`, import.meta.url), "utf8"));
const map = mock<MapData>("map.json");
const people = mock<Person[]>("people.json");
const timeline = mock<Timeline>("timeline.json");
const now = mock<NowData>("now.json");

describe("time helpers", () => {
  it("reads the day and hour from the string, whatever the machine time zone", () => {
    expect(dayOf("2026-12-05T23:00:00-06:00")).toBe("2026-12-05");
    expect(hourOf("2026-12-05T23:00:00-06:00")).toBe(23);
  });
  it("formats labels", () => {
    expect(hourLabel(0)).toBe("12:00 AM");
    expect(hourLabel(14)).toBe("2:00 PM");
    expect(hourLabel(15, true)).toBe("3p");
    expect(clockLabel("2026-12-05T23:04:00-06:00")).toBe("11:04 PM");
    expect(dayLabel("2026-12-05")).toBe("Sat, Dec 5");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("mock files follow the contract", () => {
  const nodeIds = new Set(map.nodes.map((n) => n.id));
  const stateKeys = new Set([...map.states.map((s) => s.key), "asleep"]);
  it("map positions are between 0 and 1 and edges point at real circles", () => {
    for (const n of map.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(1);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeLessThanOrEqual(1);
      expect(stateKeys.has(n.state)).toBe(true);
    }
    for (const [a, b] of map.edges) expect(nodeIds.has(a) && nodeIds.has(b)).toBe(true);
  });
  it("timeline rows are hourly, use known states and real circles", () => {
    for (const p of people) {
      const rows = timeline[p.alias];
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r.t).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00-0[56]:00$/);
        expect(stateKeys.has(r.state)).toBe(true);
        if (r.state === "asleep") expect(r.node).toBeNull();
        else expect(nodeIds.has(r.node as string)).toBe(true);
      }
    }
  });
  it("now.json covers every person", () => {
    expect(now.people.map((p) => p.alias).sort()).toEqual(people.map((p) => p.alias).sort());
  });
});

describe("placeReading", () => {
  it("puts a circle's own averages back on that circle", () => {
    for (const n of map.nodes) expect(placeReading(map, n.means!)?.id).toBe(n.id);
  });
  it("works with a partial reading and returns null without scaling numbers", () => {
    expect(placeReading(map, { hr: 130, steps: 4700 })?.state).toBe("active");
    expect(placeReading({ ...map, scaling: undefined }, { hr: 130 })).toBeNull();
  });
});

describe("usualStates", () => {
  it("uses people.json when it has 24 entries and the timeline otherwise", () => {
    const a = people.find((p) => p.alias === "A")!;
    expect(usualStates(a, [])).toEqual(a.usual_states);
    const computed = usualStates({ ...a, usual_states: undefined }, timeline.A);
    expect(computed).toHaveLength(24);
    expect(computed[3]).toBe("asleep");
  });
});

describe("pickReplayStory", () => {
  it("picks a day and person with a workout followed by Fatigued hours", async () => {
    const { pickReplayStory } = await import("@/lib/states");
    const story = pickReplayStory(timeline)!;
    const rows = timeline[story.alias!].filter((r) => r.t.startsWith(story.day));
    const w = rows.findIndex((r) => r.workout);
    expect(w).toBeGreaterThanOrEqual(0);
    expect(rows.slice(w).some((r) => r.state === "fatigued")).toBe(true);
  });
  it("falls back to the fullest day when nobody has a workout", async () => {
    const { pickReplayStory } = await import("@/lib/states");
    const quiet = { A: timeline.A.map((r) => ({ ...r, workout: false })) };
    expect(pickReplayStory(quiet)).toEqual({ day: "2026-12-05", alias: null });
  });
});

describe("fingerprintSentence", () => {
  it("names the main states and when Fatigued starts", async () => {
    const { fingerprintSentence } = await import("@/lib/states");
    const s = fingerprintSentence("Participant A", timeline.A, map);
    expect(s).toMatch(/^Participant A spends \d+% of recorded waking hours in Rested and Fatigued\. \d+ Fatigued hours, the earliest at 4 PM\.$/);
    const calm = timeline.A.filter((r) => r.state !== "fatigued");
    expect(fingerprintSentence("Participant A", calm, map)).toContain("No Fatigued hours have been recorded.");
    expect(fingerprintSentence("X", [], map)).toBe("X has no waking readings yet.");
  });
});
