import type { User } from "@clerk/nextjs/server";
import { displayName, metaOf, parseTeamKey, saveMeta, teamKey, type TeamRecord } from "./account";

type Clerk = Parameters<typeof saveMeta>[0];

export interface TeamSummary {
  key: string;
  name: string;
  role: "owner" | "member";
  owner: string;
  people: number;
  /** Sample participants added to the team for a demo. Not counted in people. */
  samples: number;
}

/** Teams this person owns or joined, and invitations waiting for an answer. */
export async function teamsFor(client: Clerk, user: User): Promise<{ teams: TeamSummary[]; invites: TeamSummary[] }> {
  const meta = metaOf(user);
  const teams: TeamSummary[] = (meta.fm_teams ?? []).map((t) => ({
    key: teamKey(user.id, t.id),
    name: t.name,
    role: "owner",
    owner: displayName(user),
    people: t.members.length + 1,
    samples: t.samples?.length ?? 0,
  }));

  const joined = meta.fm_member_of ?? [];
  const invited = (meta.fm_invites ?? []).filter((k) => !joined.includes(k));
  const owners = new Map<string, User | null>();
  const lookup = async (key: string): Promise<{ owner: User; team: TeamRecord } | null> => {
    let ownerId: string;
    let teamId: string;
    try {
      ({ ownerId, teamId } = parseTeamKey(key));
    } catch {
      return null;
    }
    if (!owners.has(ownerId)) owners.set(ownerId, await client.users.getUser(ownerId).catch(() => null));
    const owner = owners.get(ownerId);
    const team = owner ? (metaOf(owner).fm_teams ?? []).find((t) => t.id === teamId) : undefined;
    return owner && team ? { owner, team } : null;
  };

  const invites: TeamSummary[] = [];
  for (const key of joined) {
    const hit = await lookup(key);
    // A team that was deleted, or one this person was removed from, drops out of the list.
    if (hit && hit.team.members.includes(user.id)) teams.push({ key, name: hit.team.name, role: "member", owner: displayName(hit.owner), people: hit.team.members.length + 1, samples: hit.team.samples?.length ?? 0 });
  }
  for (const key of invited) {
    const hit = await lookup(key);
    if (hit) invites.push({ key, name: hit.team.name, role: "member", owner: displayName(hit.owner), people: hit.team.members.length + 1, samples: hit.team.samples?.length ?? 0 });
  }
  return { teams, invites };
}
