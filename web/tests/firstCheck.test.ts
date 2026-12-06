import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { missLine } from "../components/FirstCheck";

const check = JSON.parse(readFileSync(new URL("../public/data/signals.json", import.meta.url), "utf8")).onset_check;

describe("first check: where the misses are", () => {
  it("is worked out from the engine's counts for the snapshot", () => {
    // D and F: 0 of 5 each, recorded sleep a median of 5 and 4 hours after the predicted time.
    expect(missLine(check)).toBe(
      "10 of the 13 nights it missed belong to 2 people who usually stayed awake 4 to 5 hours past the predicted time (their median). Staying awake past that time is what the team board is there to point out.",
    );
  });

  it("says nothing when the counts do not show such a group", () => {
    const row = (periods: number, close: number, gap: number) => ({ periods, close, close_plain_rule: 0, median_gap_hours: gap });
    expect(missLine({ window_hours: 2, nights: row(10, 10, 0), by_person: { A: row(5, 5, 0), B: row(5, 5, 1) } })).toBeNull();
    // Misses, but nobody's sleep usually came more than the window after the prediction.
    expect(missLine({ window_hours: 2, nights: row(10, 6, 1), by_person: { A: row(5, 3, 1), B: row(5, 3, -3) } })).toBeNull();
    // The late group holds under half of the misses.
    expect(missLine({ window_hours: 2, nights: row(15, 8, 1), by_person: { A: row(5, 4, 4), B: row(5, 2, 1), C: row(5, 2, -3) } })).toBeNull();
    expect(missLine({ window_hours: 2, nights: row(5, 2, 4), by_person: { A: row(5, 2, 4) } })).toMatch(/^3 of the 3 nights it missed belong to one person who usually stayed awake 4 hours past/);
  });
});
