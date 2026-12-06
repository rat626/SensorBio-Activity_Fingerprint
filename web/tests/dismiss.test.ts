import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DISMISS_MAX, dismissId, parseDismissed, parseDismissId, withDismissal } from "../lib/dismiss";
import type { SignalsData } from "../lib/signals";

describe("dismissal ids", () => {
  it("joins whose card and which event", () => {
    expect(dismissId("E", "rest_hr_high:2026-12-04:awake")).toBe("E|rest_hr_high:2026-12-04:awake");
    expect(parseDismissId("E|rest_hr_high:2026-12-04:awake")).toBe("E|rest_hr_high:2026-12-04:awake");
  });

  it("turns down anything that is not a plain alias and key", () => {
    expect(dismissId("", "x")).toBeNull();
    expect(dismissId("E", "")).toBeNull();
    expect(dismissId("E", "has space")).toBeNull();
    expect(dismissId("someone@example.com", "k")).toBeNull();
    expect(parseDismissId("no-bar")).toBeNull();
    expect(parseDismissId(42)).toBeNull();
    expect(parseDismissId("E|" + "k".repeat(81))).toBeNull();
  });

  it("cleans a stored list", () => {
    expect(parseDismissed("nope")).toEqual([]);
    expect(parseDismissed(["E|a:1", "E|a:1", 7, "bad id", "D|b:2"])).toEqual(["E|a:1", "D|b:2"]);
    const many = Array.from({ length: DISMISS_MAX + 20 }, (_, i) => `E|k:${i}`);
    const kept = parseDismissed(many);
    expect(kept).toHaveLength(DISMISS_MAX);
    expect(kept.at(-1)).toBe(`E|k:${DISMISS_MAX + 19}`);
  });

  it("adds on dismiss, removes on undo, and never repeats", () => {
    const one = withDismissal([], "E|a:1", true);
    expect(one).toEqual(["E|a:1"]);
    expect(withDismissal(one, "E|a:1", true)).toEqual(["E|a:1"]);
    expect(withDismissal(one, "E|a:1", false)).toEqual([]);
    expect(withDismissal(one, "D|b:2", false)).toEqual(["E|a:1"]);
  });
});

describe("the engine's dismissal fields in signals.json", () => {
  const data = JSON.parse(readFileSync(join(__dirname, "../public/data/signals.json"), "utf8")) as SignalsData;
  const rules = new Map(data.rules.map((r) => [r.id, r]));

  it("gives every rule a dismissal in words, or none", () => {
    for (const r of data.rules) {
      expect(r.dismiss === null || (typeof r.dismiss?.label === "string" && typeof r.dismiss?.done === "string"), r.id).toBe(true);
    }
    // Short sleep is counted from the nights themselves, so it has no "I know the reason" button.
    expect(rules.get("sleep_short")?.dismiss).toBeNull();
    expect(rules.get("rest_hr_high")?.dismiss?.label).toBe("This was exercise");
  });

  it("gives every flagged card that can be dismissed a key the site can store", () => {
    let dismissable = 0;
    for (const [alias, person] of Object.entries(data.people)) {
      for (const s of person.signals) {
        if (s.status !== "flag" || !rules.get(s.rule)?.dismiss) continue;
        dismissable += 1;
        expect(typeof s.flag_key, `${alias} ${s.rule}`).toBe("string");
        expect(dismissId(alias, s.flag_key!), `${alias} ${s.rule}`).not.toBeNull();
      }
    }
    expect(dismissable).toBeGreaterThan(0);
  });

  it("explains every hour the rest heart rate rule checked", () => {
    let hours = 0;
    for (const person of Object.values(data.people)) {
      for (const s of person.signals) {
        for (const h of s.hours_checked ?? []) {
          hours += 1;
          expect(h.reason.length).toBeGreaterThan(10);
          expect(typeof h.exercise_likely).toBe("boolean");
          expect(h.t).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:/);
        }
      }
    }
    expect(hours).toBeGreaterThan(0);
  });
});
