// GET /api/me/timeline: the signed-in person's own hourly rows, built from their
// linked band. It can only ever return the caller's data.

import { parseAge } from "@/lib/age";
import { displayName, handle, HttpError, json, metaOf, requireUser } from "@/lib/server/account";
import { accessFor } from "@/lib/server/link";
import { loadMapFile } from "@/lib/server/mapFile";
import { LiveError } from "@/lib/server/sensorbio";
import { cachedTimeline } from "@/lib/server/timeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function GET(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const user = await client.users.getUser(userId);
    const access = await accessFor(client, user);
    if (!access) throw new HttpError(409, "not_linked", "Link your Sensor Bio band first.");
    const url = new URL(req.url);
    const map = await loadMapFile(url.origin);
    if (!map) throw new HttpError(500, "map_missing", "The state map could not be loaded.");
    const days = Number(url.searchParams.get("days")) || 4;
    try {
      const built = await cachedTimeline(access.cacheKey, access.auth, map, days, parseAge(metaOf(user).fm_age));
      return json({ name: displayName(user), ...built });
    } catch (e) {
      if (e instanceof LiveError) throw new HttpError(502, e.code, "Sensor Bio could not be read just now. Try again in a minute.");
      throw e;
    }
  });
}
