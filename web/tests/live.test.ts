import { describe, expect, it } from "vitest";
import { ageLabel, holdPlacement, mergeLive, parseLive, steady, type Held } from "@/lib/live";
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

describe("holdPlacement", () => {
  const at = (node: string, state: string, extra: Partial<NowPerson> = {}): NowPerson => ({ alias: "L", node, state, hours_fatigued_today: 0, ...extra });
  const run = (readings: NowPerson[]) => readings.reduce<Held | undefined>((h, r, i) => holdPlacement(h, r, 1000 + i), undefined)!;

  it("shows the first reading as it is", () => {
    expect(run([at("n10", "active")]).shown).toMatchObject({ node: "n10", state: "active" });
  });

  it("holds the dot through one odd reading and says what it is waiting on", () => {
    const h = run([at("n10", "active"), at("n3", "rested", { hr: 70 })]);
    expect(h.shown).toMatchObject({ node: "n10", state: "active", pending_state: "rested", hr: 70 });
    const back = holdPlacement(h, at("n10", "active"));
    expect(back.shown).toMatchObject({ node: "n10", state: "active" });
    expect(back.shown.pending_state).toBeUndefined();
    expect(back.pending).toBeUndefined();
  });

  it("moves after two readings in a row agree on the new state, even on different circles", () => {
    const h = run([at("n10", "active"), at("n3", "rested"), at("n4", "rested")]);
    expect(h.shown).toMatchObject({ node: "n4", state: "rested", moved_from: "active", moved_at: 1002 });
    expect(h.shown.pending_state).toBeUndefined();
  });

  it("does not move when two odd readings disagree with each other", () => {
    const h = run([at("n10", "active"), at("n3", "rested"), at("n13", "recovering")]);
    expect(h.shown).toMatchObject({ node: "n10", state: "active", pending_state: "recovering" });
  });

  it("within one state, changes circle only when the same circle comes up twice", () => {
    expect(run([at("n3", "rested"), at("n4", "rested"), at("n6", "rested")]).shown.node).toBe("n3");
    const h = run([at("n3", "rested"), at("n4", "rested"), at("n4", "rested")]);
    expect(h.shown.node).toBe("n4");
    expect(h.shown.moved_from).toBeUndefined();
  });

  it("keeps the note about the last change while the state stays the same", () => {
    const h = run([at("n10", "active"), at("n3", "rested"), at("n3", "rested"), at("n3", "rested", { hr: 66 })]);
    expect(h.shown).toMatchObject({ moved_from: "active", moved_at: 1002, hr: 66 });
  });
});

describe("steady", () => {
  it("does not count the same reading twice", () => {
    const first = { alias: "S", node: "n10", state: "active", hours_fatigued_today: 0 };
    const odd = { alias: "S", node: "n3", state: "rested", hours_fatigued_today: 0, reading_age_minutes: 1 };
    steady([first]);
    expect(steady([odd])[0].state).toBe("active");
    expect(steady([odd])[0].state).toBe("active");
    expect(steady([{ ...odd, reading_age_minutes: 2 }])[0].state).toBe("rested");
  });
});
