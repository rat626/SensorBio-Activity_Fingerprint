import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compareRatings, fill, parseRating, parseRatings, RATINGS_MAX } from "../lib/rating";
import type { SignalsData } from "../lib/signals";

const ok = { who: "E", t: "2026-12-06T11:02:03.000Z", hour: "2026-12-05T11:00:00-06:00", felt: 6, predicted: 4.66 };

describe("self-ratings", () => {
  it("keeps a well-formed rating and turns down the rest", () => {
    expect(parseRating(ok)).toEqual(ok);
    expect(parseRating({ ...ok, predicted: null })?.predicted).toBeNull();
    expect(parseRating({ ...ok, felt: 0 })).toBeNull();
    expect(parseRating({ ...ok, felt: 10 })).toBeNull();
    expect(parseRating({ ...ok, felt: 5.5 })).toBeNull();
    expect(parseRating({ ...ok, predicted: 12 })).toBeNull();
    expect(parseRating({ ...ok, who: "someone@example.com" })).toBeNull();
    expect(parseRating({ ...ok, hour: "yesterday" })).toBeNull();
    expect(parseRating(null)).toBeNull();
    expect(parseRatings("nope")).toEqual([]);
    expect(parseRatings(Array.from({ length: RATINGS_MAX + 5 }, () => ok))).toHaveLength(RATINGS_MAX);
  });

  it("compares felt with predicted the way the engine does", () => {
    // engine.signals.compare_ratings on the same records: mean_difference 0.4, mean_gap 1.0, close 4, sleepier.
    const records = [
      { felt: 5, predicted: 4 },
      { felt: 6, predicted: 5.5 },
      { felt: 3, predicted: 4 },
      { felt: 7, predicted: 5 },
      { felt: 4, predicted: 4.5 },
      { felt: 8, predicted: null },
    ];
    expect(compareRatings(records, 5, 1)).toEqual({ ratings: 6, pairs: 5, need: 5, ready: true, mean_difference: 0.4, mean_gap: 1, close: 4, direction: "sleepier" });
    expect(compareRatings(records.slice(0, 3), 5, 1)).toEqual({ ratings: 3, pairs: 3, need: 5, ready: false });
    expect(compareRatings([{ felt: 3, predicted: 5 }], 1, 1).direction).toBe("more alert");
    expect(compareRatings([{ felt: 5, predicted: 5 }], 1, 1).direction).toBe("the same");
  });

  it("fills the engine's own sentences", () => {
    const data = JSON.parse(readFileSync(join(__dirname, "../public/data/signals.json"), "utf8")) as SignalsData;
    const spec = data.self_rating!;
    expect(spec.scale.map((s) => s.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(spec.min_pairs).toBeGreaterThan(0);
    const summary = fill(spec.summary, { n: 5, direction: "sleepier", gap: "1.0", close: 4 });
    expect(summary).toBe("Over 5 ratings you felt sleepier than predicted by 1.0 points on average; 4 of 5 were within 1 point.");
    expect(fill(spec.collecting, { need: 5, have: 2 })).not.toMatch(/[{}]/);
    // A first check, never a validation or an accuracy claim.
    expect(spec.caveat).toMatch(/not a validation/);
    expect(`${spec.summary} ${spec.collecting} ${spec.title}`).not.toMatch(/accura|validat/i);
  });
});
