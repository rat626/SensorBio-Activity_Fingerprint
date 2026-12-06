// GET /api/now: the live band wearer's newest reading, placed on the map,
// in the now.json shape.
//
// Settings (server environment only):
//   SENSORBIO_API_KEY  organization API key
//   LIVE_PARTICIPANT   the wearer's name as the dashboard shows it (or email / id)
//   LIVE_ALIAS         label shown on the site, default "Live"
//   LIVE_NAMES         optional JSON {"email": "name"}: shows that name on the band's live row (only the name is sent)
//   LIVE_TEAM          optional. "auto" adds up to 8 more live rows: every other member whose band
//                      uploaded in the last 60 minutes, as "Live 2", "Live 3", ... (no names).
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
import { fetchLiveReading, isoWithOffset, listUsers, LiveError, recentUploaders, resolveParticipant, type LiveReading } from "../../../lib/server/sensorbio";
import { namesById, parseLiveNames } from "../../../lib/server/liveNames";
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
    const alias = (process.env.LIVE_ALIAS ?? "Live").trim() || "Live";
    const follow = participant.toLowerCase() === "auto" ? "auto" : "pinned";
    // LIVE_NAMES: names for bands whose wearers agreed to be shown by name. Any failure keeps "Live N".
    const liveNames = parseLiveNames(process.env.LIVE_NAMES);
    const nameOf: Map<string, string> = liveNames.size > 0 ? await listUsers(key).then((u) => namesById(u, liveNames)).catch(() => new Map()) : new Map();
    const personFor = (r: LiveReading, a: string, f: string, wearer = true, name?: string) => {
      // LIVE_AGE is the main wearer's age only.
      const p = placeReading(line == null || !wearer ? map : { ...map, hr_moderate: line }, { hr: r.hr, rmssd: r.rmssd, steps: r.steps, hours_awake: r.hours_awake });
      if (!p) return null;
      // The band reports a sleep only after it ends, so this reading can count as awake while the wearer sleeps.
      // The rule and its words are the engine's (signals.json). "state" stays the placement by the heart numbers.
      const maybeAsleep = possiblyAsleep({ alias: a, t: r.t, hr: r.hr, steps: r.steps }, spec) && spec ? asleepFlag(a, spec) : undefined;
      return {
        alias: a,
        label: name ?? a,
        node: p.node,
        state: p.state,
        ...(maybeAsleep ? { possibly_asleep: maybeAsleep } : {}),
        hours_fatigued_today: null,
        live: true,
        // "auto" follows whichever band uploaded most recently, so the wearer can change. Says nothing about who.
        follow: f,
        reading_age_minutes: r.reading_age_minutes,
        t: r.t,
        hr: r.hr,
        rmssd: r.rmssd,
        rmssd_age_minutes: r.rmssd_age_minutes,
        steps: r.steps,
        hours_awake: r.hours_awake,
        sleep_hours: r.sleep_hours,
        effective_awake: r.effective_awake,
        last_upload_age_minutes: r.last_upload_age_minutes,
        placement: { method: p.method, features_used: p.features_used, distance: Math.round(p.distance * 100) / 100 },
      };
    };
    const main = personFor(reading, alias, follow, true, nameOf.get(userId));
    if (!main) return fail(500, "placement_failed", "The reading could not be placed on the map.");

    // Optional extra live rows (LIVE_TEAM=auto). Any failure here leaves the main wearer untouched.
    const extra: NonNullable<ReturnType<typeof personFor>>[] = [];
    if ((process.env.LIVE_TEAM ?? "").trim().toLowerCase() === "auto") {
      try {
        // Named wearers (LIVE_NAMES) come first, so a full board never pushes them off; a band with no
        // reading in the last 90 minutes is still left out below.
        const named = [...nameOf.keys()].filter((id) => id !== userId);
        const recent = (await recentUploaders(key, 60, 9, now)).filter((id) => id !== userId && !named.includes(id));
        const ids = [...named, ...recent].slice(0, 8);
        const readings = await Promise.all(ids.map((id) => fetchLiveReading(key, id, now).catch(() => null)));
        let n = 2;
        for (const [i, r] of readings.entries()) {
          if (!r || r.hr === null) continue;
          const p = personFor(r, `${alias} ${n}`, "auto", false, nameOf.get(ids[i]));
          if (p) {
            extra.push(p);
            n++;
          }
        }
      } catch {
        /* keep the main wearer only */
      }
    }
    const body = {
      as_of: isoWithOffset(now, reading.tz_offset_mins),
      people: [main, ...extra],
    };
    cached = { at: now, body };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store", "X-Live-Cache": "miss" } });
  } catch (e) {
    if (e instanceof LiveError) return fail(e.status, e.code, e.message);
    return fail(502, "upstream_error", "The Sensor Bio API could not be reached.");
  }
}
