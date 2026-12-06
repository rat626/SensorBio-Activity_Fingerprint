// GET /api/now: the live band wearer's newest reading, placed on the map,
// in the now.json shape.
//
// Settings (server environment only):
//   SENSORBIO_API_KEY  organization API key
//   LIVE_PARTICIPANT   the wearer's name as the dashboard shows it (or email / id)
//   LIVE_ALIAS         label shown on the site, default "Live"
//   LIVE_AGE           the wearer's age in years (optional). Moves the heart-rate line for
//                      Active; without it the engine's assumed age of 25 is used.
//
// A reading that meets the engine's "possibly asleep" rule carries possibly_asleep: {label, note, basis};
// the site and the app then show that label in place of "state".
//
// The response never contains the wearer's name, email or Sensor Bio id.
// Without the key or LIVE_PARTICIPANT it answers 503 and the site keeps
// showing the snapshot.

import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { fetchLiveReading, isoWithOffset, LiveError, resolveParticipant } from "../../../lib/server/sensorbio";
import { lineForAge, parseAge } from "../../../lib/age";
import { asleepFlag, possiblyAsleep, type PossiblyAsleepSpec } from "../../../lib/asleepCheck";
import { placeReading, type MapFile } from "../../../lib/server/place";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_DIRS = ["public/data", "public/data/mock"];

/** Reads one of the site's own data files: from disk when it is there, otherwise from this deployment's public address. */
async function loadData<T>(origin: string, name: string): Promise<T | null> {
  for (const dir of DATA_DIRS) {
    try {
      return JSON.parse(await fs.readFile(path.join(process.cwd(), dir, name), "utf8")) as T;
    } catch {
      /* try the next place */
    }
  }
  for (const p of [`/data/${name}`, `/data/mock/${name}`]) {
    try {
      const r = await fetch(origin + p, { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (r.ok) return (await r.json()) as T;
    } catch {
      /* try the next place */
    }
  }
  return null;
}

const loadMap = (origin: string) => loadData<MapFile>(origin, "map.json");

// The engine's "possibly asleep" rule (signals.json). Kept for the life of the server instance: it only changes with a deploy.
let asleepSpec: PossiblyAsleepSpec | null | undefined;
async function loadAsleepSpec(origin: string): Promise<PossiblyAsleepSpec | null> {
  if (asleepSpec === undefined) asleepSpec = (await loadData<{ possibly_asleep?: PossiblyAsleepSpec }>(origin, "signals.json"))?.possibly_asleep ?? null;
  return asleepSpec;
}

let cached: { at: number; body: unknown } | null = null;
const CACHE_MS = 30_000;

const fail = (status: number, error: string, message: string) =>
  NextResponse.json({ error, message }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const key = process.env.SENSORBIO_API_KEY;
  const participant = (process.env.LIVE_PARTICIPANT ?? "").trim();
  if (!key || !participant) {
    return fail(503, "live_not_configured", "Live mode is off: set SENSORBIO_API_KEY and LIVE_PARTICIPANT on the server.");
  }
  if (participant.toLowerCase() === "auto" && process.env.VERCEL_ENV === "production" && process.env.LIVE_ALLOW_AUTO !== "1") {
    return fail(503, "live_not_configured", "LIVE_PARTICIPANT=auto is for local testing only.");
  }
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return NextResponse.json(cached.body, { headers: { "Cache-Control": "no-store", "X-Live-Cache": "hit" } });
  }

  try {
    const now = Date.now();
    const userId = await resolveParticipant(key, participant);
    const origin = new URL(req.url).origin;
    const [reading, map, spec] = await Promise.all([fetchLiveReading(key, userId, now), loadMap(origin), loadAsleepSpec(origin)]);
    if (reading.hr === null) {
      return fail(404, "no_recent_reading", "No heart-rate reading in the last 90 minutes. Open the Sensor Bio app on the wearer's phone so the band syncs.");
    }
    if (!map) return fail(500, "map_missing", "map.json could not be loaded.");
    // The age and the line it gives stay on the server: the answer is public and the line would give the age away.
    const age = parseAge(process.env.LIVE_AGE);
    const line = lineForAge(map.hr_moderate, age);
    const placed = placeReading(line == null ? map : { ...map, hr_moderate: line }, { hr: reading.hr, rmssd: reading.rmssd, steps: reading.steps, hours_awake: reading.hours_awake });
    if (!placed) return fail(500, "placement_failed", "The reading could not be placed on the map.");

    const alias = (process.env.LIVE_ALIAS ?? "Live").trim() || "Live";
    // The band reports a sleep only after it ends, so this reading can count as awake while the wearer sleeps.
    // The rule and its words are the engine's (signals.json). "state" stays the placement by the heart numbers.
    const maybeAsleep = possiblyAsleep({ alias, t: reading.t, hr: reading.hr, steps: reading.steps }, spec) && spec ? asleepFlag(alias, spec) : undefined;
    const body = {
      as_of: isoWithOffset(now, reading.tz_offset_mins),
      people: [
        {
          alias,
          label: alias,
          node: placed.node,
          state: placed.state,
          ...(maybeAsleep ? { possibly_asleep: maybeAsleep } : {}),
          hours_fatigued_today: null,
          live: true,
          // "auto" follows whichever band uploaded most recently, so the wearer can change. Says nothing about who.
          follow: participant.toLowerCase() === "auto" ? "auto" : "pinned",
          reading_age_minutes: reading.reading_age_minutes,
          t: reading.t,
          hr: reading.hr,
          rmssd: reading.rmssd,
          rmssd_age_minutes: reading.rmssd_age_minutes,
          steps: reading.steps,
          hours_awake: reading.hours_awake,
          sleep_hours: reading.sleep_hours,
          effective_awake: reading.effective_awake,
          last_upload_age_minutes: reading.last_upload_age_minutes,
          placement: { method: placed.method, features_used: placed.features_used, distance: Math.round(placed.distance * 100) / 100 },
        },
      ],
    };
    cached = { at: now, body };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store", "X-Live-Cache": "miss" } });
  } catch (e) {
    if (e instanceof LiveError) return fail(e.status, e.code, e.message);
    return fail(502, "upstream_error", "The Sensor Bio API could not be reached.");
  }
}
