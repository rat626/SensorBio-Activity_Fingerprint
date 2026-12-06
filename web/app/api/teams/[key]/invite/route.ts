// POST /api/teams/<key>/invite { email }: owner only.
// Nobody is added to a team by someone else: the person has to accept, because joining
// shares their body states with the team. Someone who already has an account sees the
// invitation under My teams. Someone new gets an email with a sign-up link.

import { handle, HttpError, json, loadTeam, MAX_TEAM_MEMBERS, metaOf, requireMember, requireUser, saveMeta, saveTeam, verifiedEmails } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => {
    const { key } = await ctx.params;
    const { userId, client } = await requireUser();
    const loaded = await loadTeam(client, key);
    if (requireMember(loaded, userId) !== "owner") throw new HttpError(403, "owner_only", "Only the team's owner can invite people.");
    const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email) || email.length > 200) throw new HttpError(400, "bad_email", "That does not look like an email address.");
    if (loaded.team.members.length + loaded.team.invited.length >= MAX_TEAM_MEMBERS) {
      throw new HttpError(409, "team_full", `A team can have up to ${MAX_TEAM_MEMBERS} people.`);
    }

    // Only an account that has proved it owns this address counts as "already here".
    const existing = (await client.users.getUserList({ emailAddress: [email], limit: 5 })).data.find((u) => verifiedEmails(u).includes(email));
    if (existing && (existing.id === loaded.ownerId || loaded.team.members.includes(existing.id))) {
      throw new HttpError(409, "already_member", "That person is already on the team.");
    }
    if (!loaded.team.invited.includes(email)) await saveTeam(client, loaded, { ...loaded.team, invited: [...loaded.team.invited, email] });

    let emailed = false;
    if (existing) {
      const invites = metaOf(existing).fm_invites ?? [];
      if (!invites.includes(key)) await saveMeta(client, existing.id, { fm_invites: [...invites, key] });
    } else {
      const join = `/join/${key}?k=${loaded.team.secret}`;
      try {
        await client.invitations.createInvitation({
          emailAddress: email,
          redirectUrl: `${new URL(req.url).origin}/sign-up?redirect_url=${encodeURIComponent(join)}`,
          ignoreExisting: true,
        });
        emailed = true;
      } catch {
        emailed = false; // the invite link still works, so the owner can send it themselves
      }
    }
    return json({ invited: email, emailed });
  });
}
