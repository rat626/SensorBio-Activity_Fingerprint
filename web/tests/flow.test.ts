import { describe, expect, it } from "vitest";
import { MIN_OWN_SAMPLES, moves, outlook, stateAfter, stateFlow, stayShare } from "@/lib/flow";
import type { TimelineRow } from "@/lib/types";

/** Rows from a string, one letter per hour starting at midnight Dec 1: r a c f s, "." is a missing hour. */
const rowsOf = (letters: string, day = 1): TimelineRow[] => {
  const key: Record<string, string> = { r: "rested", a: "active", c: "recovering", f: "fatigued", s: "asleep" };
  const out: TimelineRow[] = [];
  [...letters].forEach((ch, i) => {
    if (ch === ".") return;
    const d = day + Math.floor(i / 24);
    out.push({ t: `2026-12-${String(d).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00-06:00`, node: null, state: key[ch] } as TimelineRow);
  });
  return out;
};

describe("stateFlow", () => {
  it("counts hours per state and hour-to-hour moves", () => {
    const flow = stateFlow(rowsOf("ssrraacr"));
    expect(flow.hours).toEqual({ asleep: 2, rested: 3, active: 2, recovering: 1 });
    expect(flow.total).toBe(8);
    expect(flow.waking).toBe(6);
    expect(flow.pairs.asleep).toEqual({ asleep: 1, rested: 1 });
    expect(flow.pairs.rested).toEqual({ rested: 1, active: 1 });
    expect(flow.pairs.active).toEqual({ active: 1, recovering: 1 });
    expect(flow.followed).toEqual({ asleep: 2, rested: 2, active: 2, recovering: 1 });
  });

  it("skips moves across a gap where the band was off", () => {
    const flow = stateFlow(rowsOf("ra..cr"));
    expect(flow.pairs.active).toBeUndefined();
    expect(flow.pairs.recovering).toEqual({ rested: 1 });
    expect(flow.followed.active).toBeUndefined();
  });

  it("counts a move across midnight", () => {
    const flow = stateFlow(rowsOf("r".repeat(23) + "f" + "s"));
    expect(flow.pairs.fatigued).toEqual({ asleep: 1 });
  });
});

describe("moves and stayShare", () => {
  const flow = stateFlow(rowsOf("aacaacarrr"));
  it("lists moves between different states, most frequent first, with the share of the source state", () => {
    const list = moves(flow);
    // Two moves happened twice; the one that is the larger share of its source state comes first.
    expect(list[0]).toMatchObject({ from: "recovering", to: "active", count: 2, share: 1 });
    expect(list[1]).toMatchObject({ from: "active", to: "recovering", count: 2 });
    expect(list[1].share).toBeCloseTo(2 / 5);
    expect(list[2]).toMatchObject({ from: "active", to: "rested", count: 1 });
    expect(list.every((m) => m.from !== m.to)).toBe(true);
  });
  it("gives the share of hours that stay in the same state", () => {
    expect(stayShare(flow, "active")).toBeCloseTo(2 / 5);
    expect(stayShare(flow, "fatigued")).toBeNull();
  });
});

describe("stateAfter", () => {
  it("looks a set number of hours ahead and skips hours with no reading there", () => {
    const rows = rowsOf("acr.ac");
    expect(stateAfter(rows, "active", 1)).toEqual({ counts: { recovering: 2 }, n: 2 });
    expect(stateAfter(rows, "active", 2)).toEqual({ counts: { rested: 1 }, n: 1 });
  });
});

describe("outlook", () => {
  const long = rowsOf("ssssssss" + "racracracracrrrr" + "ssssssss" + "racracracracrrrr");
  const group = [rowsOf("ssssssss" + "afafafafafafafaf" + "ssssssss" + "afafafafafafafaf")];

  it("uses the person's own history when there is enough of it", () => {
    const o = outlook(long, group, "active");
    expect(o.basis).toBe("own");
    expect(o.steps[0]).toMatchObject({ lag: 1, state: "recovering", share: 1, count: 8, n: 8 });
    expect(o.steps[1].state).toBe("rested");
    expect(o.wakingHours).toBe(32);
  });

  it("falls back to the group when the person has under 24 waking hours", () => {
    const o = outlook(rowsOf("ssssracracracrac"), group, "active");
    expect(o).toMatchObject({ basis: "group", reason: "few_hours", wakingHours: 32 });
    expect(o.steps[0].state).toBe("fatigued");
  });

  it("falls back to the group when the person has rarely been in this state", () => {
    const o = outlook(long, group, "fatigued");
    expect(MIN_OWN_SAMPLES).toBeGreaterThan(0);
    expect(o).toMatchObject({ basis: "group", reason: "few_samples" });
    expect(o.steps[0].state).toBe("active");
  });

  it("stays on the person's own history when there is no group to fall back on", () => {
    const o = outlook(rowsOf("ra"), [], "rested");
    expect(o.basis).toBe("own");
    expect(o.steps[0]).toMatchObject({ state: "active", n: 1 });
    expect(o.steps[2]).toMatchObject({ state: null, n: 0 });
  });
});
