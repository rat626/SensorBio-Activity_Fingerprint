import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { patternsFromRows, percentile, type SignalsData } from "@/lib/signals";
import type { Timeline } from "@/lib/types";

const read = <T,>(name: string) => JSON.parse(readFileSync(join(__dirname, "..", "public", "data", name), "utf8")) as T;
const signals = read<SignalsData>("signals.json");
const timeline = read<Timeline>("timeline.json");

describe("percentile", () => {
  it("interpolates between neighbours the way numpy does", () => {
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([10, 20], 5)).toBeCloseTo(10.5);
    expect(percentile([7], 95)).toBe(7);
  });
});

describe("own normal ranges", () => {
  it("match the engine's for every sample person", () => {
    const aliases = Object.keys(signals.people);
    expect(aliases.length).toBeGreaterThan(0);
    for (const alias of aliases) {
      const engine = signals.people[alias].patterns;
      const site = patternsFromRows(timeline[alias]);
      expect(site.status, alias).toBe(engine.status);
      expect(site.headline, alias).toBe(engine.headline);
      for (const s of engine.states) {
        const mine = site.states.find((x) => x.state === s.state)!;
        expect({ hours: mine.hours, need: mine.need, ready: mine.ready, label: mine.label }, `${alias} ${s.state}`).toEqual({ hours: s.hours, need: s.need, ready: s.ready, label: s.label });
        if (!s.ready) continue;
        for (const field of ["hr", "rmssd"] as const) {
          const a = mine[field]!;
          const b = s[field]!;
          expect(a.n, `${alias} ${s.state} ${field}`).toBe(b.n);
          // One decimal each side: allow a rounding tie to land either way.
          for (const k of ["low", "median", "high"] as const) expect(Math.abs(a[k] - b[k]), `${alias} ${s.state} ${field} ${k}`).toBeLessThanOrEqual(0.1001);
        }
      }
      expect(site.latest?.t, alias).toBe(engine.latest?.t);
      expect(site.latest?.state, alias).toBe(engine.latest?.state);
      expect(site.latest?.status, alias).toBe(engine.latest?.status);
      expect(site.latest?.text, alias).toBe(engine.latest?.text);
    }
  });

  it("says it is still collecting until a state has enough hours", () => {
    const few = timeline[Object.keys(timeline)[0]].slice(0, 10);
    const p = patternsFromRows(few);
    expect(p.status).toBe("collecting");
    expect(p.headline).toMatch(/^Still collecting: \d+ hours so far\. A state needs 24 hours/);
    expect(p.states.every((s) => !s.ready && s.hr === undefined)).toBe(true);
    expect(p.latest?.text).toBeUndefined();
  });
});

describe("signals.json", () => {
  it("has a rule for every card and the fixed texts the page shows", () => {
    const ids = new Set(signals.rules.map((r) => r.id));
    for (const person of Object.values(signals.people)) for (const s of person.signals) expect(ids.has(s.rule)).toBe(true);
    expect(signals.disclaimer).toMatch(/not a medical device/);
    expect(signals.urgent.length).toBeGreaterThan(20);
    expect(signals.not_available.length).toBeGreaterThan(0);
  });
});
