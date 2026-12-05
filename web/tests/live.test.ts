import { describe, expect, it } from "vitest";
import { ageLabel, mergeLive, parseLive } from "@/lib/live";
import type { NowPerson } from "@/lib/types";

const snapshot: NowPerson[] = [
  { alias: "A", node: "n12", state: "fatigued", hours_fatigued_today: 7 },
  { alias: "F", node: "n4", state: "rested", hours_fatigued_today: 0, live: true },
];

describe("mergeLive", () => {
  it("replaces the wearer's snapshot entry and marks only them live", () => {
    const merged = mergeLive(snapshot, [{ alias: "F", node: "n6", state: "active", hours_fatigued_today: 0, reading_age_minutes: 2 }]);
    expect(merged).toHaveLength(2);
    expect(merged[1]).toMatchObject({ alias: "F", node: "n6", state: "active", live: true, reading_age_minutes: 2 });
    expect(merged[0].live).toBe(false);
  });
  it("adds a wearer who is not in the snapshot", () => {
    const merged = mergeLive(snapshot, [{ alias: "L", node: "n1", state: "rested" } as NowPerson]);
    expect(merged.map((p) => p.alias)).toEqual(["A", "F", "L"]);
    expect(merged[2]).toMatchObject({ live: true, hours_fatigued_today: 0 });
    expect(merged[1].live).toBe(false);
  });
});

describe("parseLive", () => {
  it("keeps valid entries and drops ones marked not live", () => {
    const body = { as_of: "x", people: [{ alias: "F", node: "n6", state: "active" }, { alias: "A", node: "n1", state: "rested", live: false }, null] };
    expect(parseLive(body).map((p) => p.alias)).toEqual(["F"]);
  });
  it("rejects a response in the wrong shape", () => {
    expect(() => parseLive({ error: "no key" })).toThrow();
  });
});

describe("ageLabel", () => {
  it("reads naturally", () => {
    expect(ageLabel(0.2)).toBe("under a minute old");
    expect(ageLabel(2.4)).toBe("2 min old");
    expect(ageLabel(75)).toBe("1 h 15 min old");
    expect(ageLabel(undefined)).toBe("age unknown");
  });
});
