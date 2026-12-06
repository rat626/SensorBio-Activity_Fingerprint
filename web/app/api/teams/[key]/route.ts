// GET    /api/teams/<key>: one team, for its members only.
// PATCH  /api/teams/<key>: owner only. { rotate: true } replaces the invite link.
//                          { samples: ["A", "B"] } sets which sample participants are on the team.
// DELETE /api/teams/<key>: owner only. Removes the team for everyone.

import { parseSamples } from "@/lib/nicknames";
import { displayName, handle, HttpError, json, loadTeam, metaOf, newSecret, requireMember, requireUser, saveMeta, saveTeam } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string }> };

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const loaded = await loadTeam(client, key);
    const role = requireMember(loaded, userId);
    const ids = [loaded.ownerId, ...loaded.team.members];
    const users = (await client.users.getUserList({ userId: ids, limit: 100 })).data;
    const members = ids
      .map((id) => users.find((u) => u.id === id))
      .filter((u) => !!u)
      .map((u) => ({ id: u.id, name: displayName(u), role: u.id === loaded.ownerId ? "owner" : "member", linked: !!metaOf(u).fm_sensorbio, you: u.id === userId }));
    const origin = new URL(req.url).origin;
    return json({
      key,
      name: loaded.team.name,
      role,
      members,
      // Only the owner sees the invite link and who has been invited.
      invite_url: role === "owner" ? `${origin}/join/${key}?k=${loaded.team.secret}` : null,
      invited: role === "owner" ? loaded.team.invited : [],
      // Sample participants are public sample data shown under aliases, so every member may see which ones are here.
      samples: parseSamples(loaded.team.samples),
    });
  });
}

export function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const loaded = await loadTeam(client, key);
    if (requireMember(loaded, userId) !== "owner") throw new HttpError(403, "owner_only", "Only the team's owner can do that.");
    const body = (await req.json().catch(() => null)) as { rotate?: unknown; samples?: unknown } | null;
    if (body && Array.isArray(body.samples)) {
      // Sample participants are not accounts and share nothing new: their data is the public sample.
      const samples = parseSamples(body.samples);
      await saveTeam(client, loaded, { ...loaded.team, samples });
      return json({ samples });
    }
    if (!body?.rotate) throw new HttpError(400, "nothing_to_do", "Nothing to change.");
    const secret = newSecret();
    await saveTeam(client, loaded, { ...loaded.team, secret });
    return json({ invite_url: `${new URL(req.url).origin}/join/${key}?k=${secret}` });
  });
}

export function DELETE(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const loaded = await loadTeam(client, key);
    if (requireMember(loaded, userId) !== "owner") throw new HttpError(403, "owner_only", "Only the team's owner can do that.");
    await saveTeam(client, loaded, null);
    // Tidy each member's own list. A stale entry is harmless, so failures are ignored.
    await Promise.all(
      loaded.team.members.map(async (id) => {
        const u = await client.users.getUser(id).catch(() => null);
        if (u) await saveMeta(client, id, { fm_member_of: (metaOf(u).fm_member_of ?? []).filter((k) => k !== key) }).catch(() => undefined);
      }),
    );
    return json({ deleted: true });
  });
}
