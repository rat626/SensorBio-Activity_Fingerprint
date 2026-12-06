// GET  /api/teams: teams the signed-in person owns or joined, and their invitations.
// POST /api/teams: create a team. The creator is its owner.

import { handle, HttpError, json, MAX_TEAMS_OWNED, metaOf, newSecret, newTeamId, requireUser, saveMeta, teamKey, type TeamRecord } from "@/lib/server/account";
import { teamsFor } from "@/lib/server/teamList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return handle(async () => {
    const { userId, client } = await requireUser();
    return json(await teamsFor(client, await client.users.getUser(userId)));
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
    const name = typeof body?.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 2 || name.length > 60) throw new HttpError(400, "bad_name", "Give the team a name between 2 and 60 characters.");
    const mine = metaOf(await client.users.getUser(userId)).fm_teams ?? [];
    if (mine.length >= MAX_TEAMS_OWNED) throw new HttpError(409, "too_many_teams", `One person can own up to ${MAX_TEAMS_OWNED} teams.`);
    const team: TeamRecord = { id: newTeamId(), name, secret: newSecret(), created_at: new Date().toISOString(), members: [], invited: [] };
    await saveMeta(client, userId, { fm_teams: [...mine, team] });
    return json({ key: teamKey(userId, team.id), name }, 201);
  });
}
