import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MapFile } from "@/lib/server/place";
import { buildTimeline } from "@/lib/server/timeline";
import { safeReturnPath } from "@/lib/redirects";

const map = JSON.parse(readFileSync("public/data/mock/map.json", "utf8")) as MapFile;
const states = new Set(map.nodes.map((n) => n.state));

const CT = -360;
const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-12-05T12:30:00-06:00");
const START = at("2026-12-03T00:00:00-06:00");

// A reading every 10 minutes from Dec 3, except a gap on Dec 4 from 2 PM to 4 PM.
const readings: { timestamp: number; tz_offset_mins: number; bpm: number; hrv: number }[] = [];
for (let t = START; t < NOW; t += 600_000) {
  if (t >= at("2026-12-04T14:00:00-06:00") && t < at("2026-12-04T16:00:00-06:00")) continue;
  readings.push({ timestamp: t, tz_offset_mins: CT, bpm: 62, hrv: readings.length % 3 === 0 ? 45 : 0 });
}
// Asleep 11 PM to 7 AM each night.
const sleepFor = (date: string) => {
  const wake = at(`${date}T07:00:00-06:00`);
  return [{ sleep_onset: wake - 8 * 3_600_000, wakeup_time: wake }];
};

function fakeFetch(calls: string[], headers: Record<string, string>[]) {
  return vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    headers.push(init?.headers as Record<string, string>);
    const q = url.searchParams;
    let body: unknown = {};
    if (url.pathname === "/v1/biometrics") {
      const cursor = Number(q.get("last-timestamp"));
      body = { data: readings.filter((r) => r.timestamp > cursor).slice(0, Number(q.get("limit"))) };
    } else if (url.pathname === "/v1/step/details") {
      body = { metrics: [{ type: "Steps", timeseries: [{ time: `${q.get("date")}T10:00:00Z`, value: 1500 }] }] };
    } else if (url.pathname === "/v1/sleep") {
      body = { data: sleepFor(q.get("date")!) };
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("buildTimeline", () => {
  it("turns API readings into one row per recorded hour", async () => {
    const calls: string[] = [];
    const headers: Record<string, string>[] = [];
    vi.stubGlobal("fetch", fakeFetch(calls, headers));
    const built = await buildTimeline({ kind: "org", key: "k", userId: "u1" }, map, 3, NOW);

    expect(built.as_of).toBe("2026-12-05T12:30:00-06:00");
    expect(built.reading_age_minutes).toBe(10);
    const ts = built.rows.map((r) => r.t);
    expect(new Set(ts).size).toBe(ts.length);
    expect(ts[0]).toBe("2026-12-03T00:00:00-06:00");
    expect(ts[ts.length - 1]).toBe("2026-12-05T12:00:00-06:00");
    // 61 hours in range, minus the 2 waking hours with no readings.
    expect(built.rows).toHaveLength(59);
    expect(ts).not.toContain("2026-12-04T14:00:00-06:00");

    const byT = new Map(built.rows.map((r) => [r.t, r]));
    expect(byT.get("2026-12-04T03:00:00-06:00")).toMatchObject({ state: "asleep", node: null, sleep_only_state: "asleep" });
    expect(byT.get("2026-12-04T07:00:00-06:00")?.state).not.toBe("asleep");
    const ten = byT.get("2026-12-04T10:00:00-06:00")!;
    expect(ten).toMatchObject({ hr: 62, steps: 1500, sleep_only_state: "rested" });
    expect(ten.node).toBeTruthy();
    expect(states.has(ten.state)).toBe(true);
    expect(byT.get("2026-12-04T11:00:00-06:00")?.steps).toBe(0);
    // 8 hours of sleep leaves no shortfall, so the sleep-only estimate turns at 15.84 h awake.
    expect(byT.get("2026-12-04T22:00:00-06:00")?.sleep_only_state).toBe("rested");

    expect(calls.every((c) => c.includes("user_id=u1"))).toBe(true);
    expect(headers.every((h) => h.Authorization === "APIKey k")).toBe(true);
  });

  it("reads with a user token and sends no user id", async () => {
    const calls: string[] = [];
    const headers: Record<string, string>[] = [];
    vi.stubGlobal("fetch", fakeFetch(calls, headers));
    const built = await buildTimeline({ kind: "bearer", token: "tok" }, map, 1, NOW);
    expect(built.rows[0].t).toBe("2026-12-05T00:00:00-06:00");
    expect(calls.some((c) => c.includes("user_id"))).toBe(false);
    expect(headers.every((h) => h.Authorization === "Bearer tok")).toBe(true);
  });

  it("moves only the Active heart-rate line when the person gave an age", async () => {
    // Heart rate 62 all day. A line of 64 at the assumed age of 25 is 61.2 at 35 (0.28 bpm per year).
    const withLine = { ...map, hr_moderate: 64 } as MapFile;
    vi.stubGlobal("fetch", fakeFetch([], []));
    const assumed = await buildTimeline({ kind: "bearer", token: "tok" }, withLine, 1, NOW);
    vi.stubGlobal("fetch", fakeFetch([], []));
    const aged = await buildTimeline({ kind: "bearer", token: "tok" }, withLine, 1, NOW, 35);

    expect(assumed.age).toBeNull();
    expect(assumed.hr_moderate).toBe(64);
    expect(aged.age).toBe(35);
    expect(aged.hr_moderate).toBe(61.2);
    const waking = aged.rows.filter((r) => r.state !== "asleep");
    expect(waking.length).toBeGreaterThan(0);
    expect(waking.every((r) => r.state === "active")).toBe(true);
    expect(assumed.rows.filter((r) => r.state !== "asleep").some((r) => r.state !== "active")).toBe(true);
    // Sleep, the sleep-only estimate and the readings themselves do not depend on age.
    const strip = (rows: typeof aged.rows) => rows.map((r) => ({ t: r.t, hr: r.hr, rmssd: r.rmssd, steps: r.steps, sleep_only_state: r.sleep_only_state, asleep: r.state === "asleep" }));
    expect(strip(aged.rows)).toEqual(strip(assumed.rows));
  });

  it("returns no rows when the band has nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })));
    const built = await buildTimeline({ kind: "bearer", token: "tok" }, map, 2, NOW);
    expect(built.rows).toEqual([]);
    expect(built.reading_age_minutes).toBeNull();
  });
});

describe("safeReturnPath", () => {
  it("accepts paths on this site only", () => {
    expect(safeReturnPath("/join/abc-0123456789ab?k=x")).toBe("/join/abc-0123456789ab?k=x");
    expect(safeReturnPath(["/teams"])).toBe("/teams");
    expect(safeReturnPath("https://evil.example")).toBeUndefined();
    expect(safeReturnPath("//evil.example")).toBeUndefined();
    expect(safeReturnPath("/\\evil.example")).toBeUndefined();
    expect(safeReturnPath(undefined)).toBeUndefined();
  });
});
