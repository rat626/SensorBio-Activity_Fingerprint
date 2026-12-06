import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markPossiblyAsleep, possiblyAsleep, type PossiblyAsleepSpec } from "../lib/asleepCheck";
import type { NowPerson } from "../lib/types";

const spec: PossiblyAsleepSpec = {
  label: "Possibly asleep",
  rule: "rule",
  note: "note",
  group: { hr_high: 83.7, usual_hours: [3, 4, 5, 6, 7, 8, 9] },
  people: { A: { hr_high: 53, usual_hours: [3, 4, 5] } },
};

const live = (over: Partial<NowPerson>): NowPerson => ({
  alias: "Live",
  node: "n1",
  state: "rested",
  hours_fatigued_today: 0,
  live: true,
  t: "2026-12-06T05:41:00-06:00",
  hr: 62,
  steps: 0,
  hours_awake: 19,
  ...over,
});

describe("possibly asleep, for a live reading", () => {
  it("holds for the 5:41 AM case: 0 steps, heart rate 62, an hour the group is usually asleep", () => {
    expect(possiblyAsleep(live({}), spec)).toBe(true);
  });

  it("needs all three conditions, and never guesses from a missing number", () => {
    expect(possiblyAsleep(live({ steps: 12 }), spec)).toBe(false);
    expect(possiblyAsleep(live({ hr: 90 }), spec)).toBe(false);
    expect(possiblyAsleep(live({ t: "2026-12-06T14:10:00-06:00" }), spec)).toBe(false);
    expect(possiblyAsleep(live({ steps: null }), spec)).toBe(false);
    expect(possiblyAsleep(live({ hr: null }), spec)).toBe(false);
    expect(possiblyAsleep(live({ t: undefined }), spec)).toBe(false);
    expect(possiblyAsleep(live({}), null)).toBe(false);
  });

  it("uses the person's own range when the engine has one, the group's otherwise", () => {
    expect(possiblyAsleep(live({ alias: "A" }), spec)).toBe(false); // 62 is above A's own 53
    expect(possiblyAsleep(live({ alias: "A", hr: 50 }), spec)).toBe(true);
    expect(possiblyAsleep(live({ alias: "A", hr: 50, t: "2026-12-06T08:00:00-06:00" }), spec)).toBe(false); // 8 AM is not one of A's hours
  });

  it("marks the reading so it is not counted as a waking state, with the engine's words", () => {
    const [p] = markPossiblyAsleep([live({ state: "fatigued", pending_state: "rested" })], spec);
    expect(p.state).toBe("asleep");
    expect(p.measured_state).toBe("fatigued");
    expect(p.node).toBeNull();
    expect(p.pending_state).toBeUndefined();
    // The live wearer has no range of their own, so the group's is used and the flag says so.
    expect(p.possibly_asleep).toEqual({ label: "Possibly asleep", note: "note", basis: "group" });
    expect(markPossiblyAsleep([live({ alias: "A", hr: 50 })], spec)[0].possibly_asleep?.basis).toBe("own");
    // The live route's own flag is taken as it is, even before signals.json has loaded on the page.
    const [fromServer] = markPossiblyAsleep([live({ possibly_asleep: { label: "Possibly asleep", note: "from the route" } })], null);
    expect(fromServer.state).toBe("asleep");
    expect(fromServer.measured_state).toBe("rested");
    expect(fromServer.possibly_asleep?.note).toBe("from the route");
    expect(markPossiblyAsleep([fromServer], spec)[0]).toBe(fromServer); // not marked twice
    const [q] = markPossiblyAsleep([live({ steps: 300 })], spec);
    expect(q.state).toBe("rested");
    expect(q.possibly_asleep).toBeUndefined();
  });

  it("reads the rule the engine wrote to signals.json", () => {
    const data = JSON.parse(readFileSync(new URL("../public/data/signals.json", import.meta.url), "utf8"));
    const s = data.possibly_asleep as PossiblyAsleepSpec;
    expect(s.label).toBe("Possibly asleep");
    expect(s.note).toMatch(/not reliable/);
    expect(possiblyAsleep(live({}), s)).toBe(true);
    expect(possiblyAsleep(live({ t: "2026-12-06T15:00:00-06:00" }), s)).toBe(false);
    // The first check is carried with a caveat that says what it is.
    expect(data.onset_check.sentence).toMatch(/of \d+ recorded nights/);
    expect(data.onset_check.caveat).toMatch(/first check, not a validation/i);
  });
});
