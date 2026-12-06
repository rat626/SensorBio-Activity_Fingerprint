// GET  /api/teams/<key>/join?k=<secret>: the team's name, for the invitation page.
// POST /api/teams/<key>/join { k? }: join, with the invite link's secret or a waiting invitation.

import { auth, clerkClient } from "@clerk/nextjs/server";
import {
  AUTH_ON,
  displayName,
  handle,
  HttpError,
  json,
  loadTeam,
  MAX_TEAM_MEMBERS,
  metaOf,
  requireUser,
  roleIn,
  saveMeta,
  saveTeam,
  secretMatches,
  verifiedEmails,
  type LoadedTeam,
} from "@/lib/server/account";
import type { User } from "@clerk/nextjs/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string }> };

const NOT_VALID = () => new HttpError(404, "invite_not_valid", "This invitation is not valid any more. Ask the team's owner for a new link.");

function invited(loaded: LoadedTeam, user: User | null, secret: string | null): boolean {
  if (secret && secretMatches(secret, loaded.team.secret)) return true;
  if (!user) return false;
  return (metaOf(user).fm_invites ?? []).includes(loaded.key) || verifiedEmails(user).some((e) => loaded.team.invited.includes(e));
}

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    if (!AUTH_ON) throw new HttpError(503, "auth_not_configured", "Sign-in is not set up on this deployment.");
    const { key } = await ctx.params;
    const client = await clerkClient();
    const { userId } = await auth();
    const user = userId ? await client.users.getUser(userId) : null;
    const loaded = await loadTeam(client, key).catch(() => {
      throw NOT_VALID();
    });
    if (!invited(loaded, user, new URL(req.url).searchParams.get("k"))) throw NOT_VALID();
    return json({
      name: loaded.team.name,
      owner: displayName(loaded.owner),
      people: loaded.team.members.length + 1,
      signedIn: !!userId,
      already: userId ? roleIn(loaded, userId) : null,
      linked: user ? !!metaOf(user).fm_sensorbio : false,
    });
  });
}

export function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { k?: unknown } | null;
    const user = await client.users.getUser(userId);
    const loaded = await loadTeam(client, key).catch(() => {
      throw NOT_VALID();
    });
    if (roleIn(loaded, userId)) return json({ joined: true, key });
    if (!invited(loaded, user, typeof body?.k === "string" ? body.k : null)) throw NOT_VALID();
    if (loaded.team.members.length >= MAX_TEAM_MEMBERS) throw new HttpError(409, "team_full", "This team is full.");

    const mine = verifiedEmails(user);
    await saveTeam(client, loaded, {
      ...loaded.team,
      members: [...loaded.team.members, userId],
      invited: loaded.team.invited.filter((e) => !mine.includes(e)),
    });
    const meta = metaOf(user);
    await saveMeta(client, userId, {
      fm_member_of: [...new Set([...(meta.fm_member_of ?? []), key])],
      fm_invites: (meta.fm_invites ?? []).filter((k) => k !== key),
    });
    return json({ joined: true, key });
  });
}
