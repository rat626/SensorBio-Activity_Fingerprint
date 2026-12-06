// PUT /api/me/nicknames: the signed-in person names, or un-names, one member of a team they own.
//
// Body: { id, name } where id comes from nicknameId (lib/nicknames.ts) and name is the
// nickname, or null to remove it. Answer: { nicknames: { id: name } }.
// Nicknames are kept in the owner's private account record and read back only by them.
// Nobody else on the team, and no public page, ever sees them.

import { cleanNickname, NICKNAMES_MAX, parseNicknameId, parseNicknames } from "@/lib/nicknames";
import { handle, HttpError, json, metaOf, requireUser, saveMeta } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function PUT(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { id?: unknown; name?: unknown } | null;
    const id = parseNicknameId(body?.id);
    if (!id) throw new HttpError(400, "nickname_invalid", "Say which member the name is for.");
    const user = await client.users.getUser(userId);
    // Only for a team this person owns: the id ends with that team's id.
    const teamId = id.slice(id.lastIndexOf("@") + 1);
    if (!(metaOf(user).fm_teams ?? []).some((t) => t.id === teamId)) throw new HttpError(403, "owner_only", "Only the team's owner can name its members.");
    const next = parseNicknames(metaOf(user).fm_nicknames);
    if (body?.name === null || body?.name === "") {
      delete next[id];
    } else {
      const name = cleanNickname(body?.name);
      if (!name) throw new HttpError(400, "nickname_empty", "Type a name, or send null to remove it.");
      if (!(id in next) && Object.keys(next).length >= NICKNAMES_MAX) throw new HttpError(409, "too_many_nicknames", `You can name up to ${NICKNAMES_MAX} members.`);
      next[id] = name;
    }
    // The whole record is replaced, so a removed name really goes.
    await saveMeta(client, userId, { fm_nicknames: null });
    if (Object.keys(next).length > 0) await saveMeta(client, userId, { fm_nicknames: next });
    return json({ nicknames: next });
  });
}
