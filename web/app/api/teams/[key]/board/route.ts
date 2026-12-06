// GET /api/teams/<key>/board: today's hourly states for every member who has linked a
// band. Members only. Each person's rows come from their own link.

import { parseAge } from "@/lib/age";
import { displayName, handle, HttpError, json, loadTeam, metaOf, requireMember, requireUser } from "@/lib/server/account";
import { accessFor } from "@/lib/server/link";
import { loadMapFile } from "@/lib/server/mapFile";
import { cachedTimeline } from "@/lib/server/timeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function GET(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const loaded = await loadTeam(client, key);
    requireMember(loaded, userId);
    const map = await loadMapFile(new URL(req.url).origin);
    if (!map) throw new HttpError(500, "map_missing", "The state map could not be loaded.");

    const ids = [loaded.ownerId, ...loaded.team.members];
    const users = (await client.users.getUserList({ userId: ids, limit: 100 })).data;
    const members = await Promise.all(
      ids
        .map((id) => users.find((u) => u.id === id))
        .filter((u) => !!u)
        .map(async (u) => {
          const base = { id: u.id, name: displayName(u), role: u.id === loaded.ownerId ? "owner" : "member", you: u.id === userId };
          try {
            const access = await accessFor(client, u);
            if (!access) return { ...base, linked: false, rows: [], reading_age_minutes: null, as_of: null };
            // Each member's own age, if they gave one, sets their own heart-rate line for Active.
            const built = await cachedTimeline(access.cacheKey, access.auth, map, 1, parseAge(metaOf(u).fm_age));
            // Teammates get the state for each hour and nothing else: no heart rate, HRV or step counts.
            const rows = built.rows.map((r) => ({ t: r.t, node: null, state: r.state }));
            return { ...base, linked: true, rows, reading_age_minutes: built.reading_age_minutes, as_of: built.as_of };
          } catch {
            return { ...base, linked: true, rows: [], reading_age_minutes: null, as_of: null, error: "Could not read this band just now." };
          }
        }),
    );
    return json({ key, name: loaded.team.name, members });
  });
}
