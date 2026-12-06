// POST /api/teams/<key>/leave: leave a team, or turn down an invitation to it.
// POST /api/teams/<key>/leave { userId }: owner only, removes that member.

import { handle, HttpError, json, loadTeam, metaOf, requireUser, roleIn, saveMeta, saveTeam } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { userId?: unknown } | null;
    const target = typeof body?.userId === "string" && body.userId !== userId ? body.userId : userId;
    const loaded = await loadTeam(client, key);
    const myRole = roleIn(loaded, userId);
    if (target !== userId && myRole !== "owner") throw new HttpError(403, "owner_only", "Only the team's owner can remove someone.");
    if (target === loaded.ownerId) throw new HttpError(400, "owner_cannot_leave", "The owner cannot leave. Delete the team instead.");

    if (loaded.team.members.includes(target)) await saveTeam(client, loaded, { ...loaded.team, members: loaded.team.members.filter((id) => id !== target) });
    const u = await client.users.getUser(target).catch(() => null);
    if (u) {
      const meta = metaOf(u);
      await saveMeta(client, target, {
        fm_member_of: (meta.fm_member_of ?? []).filter((k) => k !== key),
        fm_invites: (meta.fm_invites ?? []).filter((k) => k !== key),
      });
    }
    return json({ left: true });
  });
}
