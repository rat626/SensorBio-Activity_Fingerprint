import { test, expect } from "vitest";
import fs from "node:fs";
import { placeReading } from "../lib/server/place";
test("high heart rate lands on an Active circle", () => {
  const map = JSON.parse(fs.readFileSync("public/data/map.json", "utf8"));
  const hi = placeReading(map, { hr: 130, rmssd: 40, steps: 0, hours_awake: 3 });
  const lo = placeReading(map, { hr: 70, rmssd: 55, steps: 0, hours_awake: 3 });
  expect(hi?.state).toBe("active");
  expect(lo?.state).not.toBe("active");
});
