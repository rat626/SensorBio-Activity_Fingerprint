// The team and linking routes, run against a stand-in for Clerk that keeps users in memory.
// These are the checks that matter for privacy: who can read a team, who can join, and
// whose band a person can link.

import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_x";
process.env.CLERK_SECRET_KEY = "sk_test_x";
process.env.SENSORBIO_API_KEY = "org-key";

type Email = { emailAddress: string; verification: { status: string } | null };
type FakeUser = { id: string; firstName: string | null; lastName: null; username: null; emailAddresses: Email[]; primaryEmailAddress: Email | null; privateMetadata: Record<string, unknown> };

const users = new Map<string, FakeUser>();
const invitations: { emailAddress: string; redirectUrl?: string }[] = [];
let current: string | null = null;

function addUser(id: string, name: string, email: string, verified = true): FakeUser {
  const e: Email = { emailAddress: email, verification: { status: verified ? "verified" : "unverified" } };
  const u: FakeUser = { id, firstName: name, lastName: null, username: null, emailAddresses: [e], primaryEmailAddress: e, privateMetadata: {} };
  users.set(id, u);
  return u;
}

const client = {
  users: {
    getUser: async (id: string) => {
      const u = users.get(id);
      if (!u) throw new Error("not found");
      return u;
    },
    updateUserMetadata: async (id: string, params: { privateMetadata?: Record<string, unknown> }) => {
      const u = users.get(id)!;
      const next = { ...u.privateMetadata };
      for (const [k, v] of Object.entries(params.privateMetadata ?? {})) {
        if (v === null) delete next[k];
        else next[k] = JSON.parse(JSON.stringify(v));
      }
      u.privateMetadata = next;
      return u;
    },
    getUserList: async (p: { userId?: string[]; emailAddress?: string[] }) => ({
      data: [...users.values()].filter(
        (u) => (!p.userId || p.userId.includes(u.id)) && (!p.emailAddress || u.emailAddresses.some((e) => p.emailAddress!.includes(e.emailAddress.toLowerCase()))),
      ),
    }),
  },
  invitations: {
    createInvitation: async (p: { emailAddress: string; redirectUrl?: string }) => {
      invitations.push(p);
      return p;
    },
  },
};

vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: current }),
  clerkClient: async () => client,
}));

const ORIGIN = "https://fatigue.example";
const call = async (fn: (req: Request, ctx: { params: Promise<{ key: string }> }) => Promise<Response>, path: string, key: string, init?: { method?: string; body?: unknown }) => {
  const req = new Request(`${ORIGIN}${path}`, { method: init?.method ?? "GET", body: init?.body !== undefined ? JSON.stringify(init.body) : undefined });
  const res = await fn(req, { params: Promise.resolve({ key }) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const teams = await import("@/app/api/teams/route");
const team = await import("@/app/api/teams/[key]/route");
const invite = await import("@/app/api/teams/[key]/invite/route");
const join = await import("@/app/api/teams/[key]/join/route");
const leave = await import("@/app/api/teams/[key]/leave/route");
const account = await import("@/app/api/account/route");
const linkRoute = await import("@/app/api/sensorbio/link/route");
const nicknames = await import("@/app/api/me/nicknames/route");
const { nicknameId, teamIdOf } = await import("@/lib/nicknames");
const name = (body: unknown) => nicknames.PUT(new Request(`${ORIGIN}/api/me/nicknames`, { method: "PUT", body: JSON.stringify(body) }));

async function makeTeam(owner: string, name = "Night shift") {
  current = owner;
  const res = await teams.POST(new Request(`${ORIGIN}/api/teams`, { method: "POST", body: JSON.stringify({ name }) }));
  expect(res.status).toBe(201);
  const key = ((await res.json()) as { key: string }).key;
  const detail = await call(team.GET, `/api/teams/${key}`, key);
  return { key, inviteUrl: detail.body.invite_url as string, secret: new URL(detail.body.invite_url as string).searchParams.get("k")! };
}

beforeEach(() => {
  users.clear();
  invitations.length = 0;
  addUser("user_owner1", "Olive", "olive@example.com");
  addUser("user_mem1", "Max", "max@example.com");
  addUser("user_out1", "Eve", "eve@example.com");
  current = null;
});

describe("teams", () => {
  it("needs a signed-in person", async () => {
    const res = await teams.GET();
    expect(res.status).toBe(401);
  });

  it("creates a team whose owner gets an invite link", async () => {
    const { key, inviteUrl } = await makeTeam("user_owner1");
    expect(inviteUrl).toContain(`/join/${key}?k=`);
    const list = (await (await teams.GET()).json()) as { teams: { key: string; role: string; people: number }[] };
    expect(list.teams).toEqual([expect.objectContaining({ key, role: "owner", people: 1 })]);
  });

  it("hides a team from people who are not on it", async () => {
    const { key } = await makeTeam("user_owner1");
    current = "user_out1";
    expect((await call(team.GET, `/api/teams/${key}`, key)).status).toBe(404);
    expect((await call(team.DELETE, `/api/teams/${key}`, key, { method: "DELETE" })).status).toBe(404);
    expect((await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "a@b.co" } })).status).toBe(404);
    expect((await call(team.GET, "/api/teams/bad key", "bad key")).status).toBe(404);
  });

  it("lets someone join with the link, and nobody without it", async () => {
    const { key, secret } = await makeTeam("user_owner1");
    current = "user_out1";
    expect((await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: { k: "wrong" } })).status).toBe(404);
    expect((await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: {} })).status).toBe(404);
    expect((await call(join.GET, `/api/teams/${key}/join?k=wrong`, key)).status).toBe(404);

    current = "user_mem1";
    const preview = await call(join.GET, `/api/teams/${key}/join?k=${secret}`, key);
    expect(preview.body).toMatchObject({ name: "Night shift", owner: "Olive", signedIn: true, already: null });
    expect((await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: { k: secret } })).status).toBe(200);

    const detail = await call(team.GET, `/api/teams/${key}`, key);
    expect(detail.body.role).toBe("member");
    expect((detail.body.members as { name: string }[]).map((m) => m.name)).toEqual(["Olive", "Max"]);
    // A member does not get the invite link or the list of invited emails.
    expect(detail.body.invite_url).toBeNull();
    expect(detail.body.invited).toEqual([]);
    // Only the owner can invite, rotate the link or delete.
    expect((await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "a@b.co" } })).status).toBe(403);
    expect((await call(team.PATCH, `/api/teams/${key}`, key, { method: "PATCH", body: { rotate: true } })).status).toBe(403);
    expect((await call(team.DELETE, `/api/teams/${key}`, key, { method: "DELETE" })).status).toBe(403);
  });

  it("switches the old link off when the owner makes a new one", async () => {
    const { key, secret } = await makeTeam("user_owner1");
    const rotated = await call(team.PATCH, `/api/teams/${key}`, key, { method: "PATCH", body: { rotate: true } });
    expect(rotated.body.invite_url).not.toContain(secret);
    current = "user_mem1";
    expect((await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: { k: secret } })).status).toBe(404);
  });

  it("invites an existing person in the app and a new person by email, and neither is added until they accept", async () => {
    const { key } = await makeTeam("user_owner1");
    expect((await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "Max@Example.com" } })).body).toMatchObject({ emailed: false });
    expect((await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "new@example.com" } })).body).toMatchObject({ emailed: true });
    expect(invitations).toHaveLength(1);
    expect(invitations[0].redirectUrl).toContain("/sign-up?redirect_url=%2Fjoin%2F");
    expect((await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "nope" } })).status).toBe(400);

    let detail = await call(team.GET, `/api/teams/${key}`, key);
    expect(detail.body.members).toHaveLength(1);
    expect(detail.body.invited).toEqual(["max@example.com", "new@example.com"]);

    current = "user_mem1";
    const mine = (await (await account.GET()).json()) as { invites: { key: string }[]; teams: unknown[] };
    expect(mine.invites.map((t) => t.key)).toEqual([key]);
    expect(mine.teams).toEqual([]);
    expect((await call(team.GET, `/api/teams/${key}`, key)).status).toBe(404);
    // Accepting needs no link: the invitation is on the account.
    expect((await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: {} })).status).toBe(200);

    current = "user_owner1";
    detail = await call(team.GET, `/api/teams/${key}`, key);
    expect(detail.body.members).toHaveLength(2);
    expect(detail.body.invited).toEqual(["new@example.com"]);
  });

  it("does not count an unverified email as an invitation", async () => {
    const { key } = await makeTeam("user_owner1");
    await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "boss@example.com" } });
    addUser("user_fake1", "Mallory", "boss@example.com", false);
    current = "user_fake1";
    expect((await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: {} })).status).toBe(404);
    // Inviting the same address again does not hand the invitation to the unverified account either.
    current = "user_owner1";
    await call(invite.POST, `/api/teams/${key}/invite`, key, { method: "POST", body: { email: "boss@example.com" } });
    expect(users.get("user_fake1")!.privateMetadata.fm_invites).toBeUndefined();
  });

  it("lets a member leave and the owner remove or delete", async () => {
    const { key, secret } = await makeTeam("user_owner1");
    for (const id of ["user_mem1", "user_out1"]) {
      current = id;
      await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: { k: secret } });
    }
    current = "user_mem1";
    expect((await call(leave.POST, `/api/teams/${key}/leave`, key, { method: "POST", body: { userId: "user_out1" } })).status).toBe(403);
    expect((await call(leave.POST, `/api/teams/${key}/leave`, key, { method: "POST", body: {} })).status).toBe(200);
    expect((await call(team.GET, `/api/teams/${key}`, key)).status).toBe(404);

    current = "user_owner1";
    expect((await call(leave.POST, `/api/teams/${key}/leave`, key, { method: "POST", body: {} })).status).toBe(400);
    expect((await call(leave.POST, `/api/teams/${key}/leave`, key, { method: "POST", body: { userId: "user_out1" } })).status).toBe(200);
    expect((await call(team.GET, `/api/teams/${key}`, key)).body.members).toHaveLength(1);
    expect((await call(team.DELETE, `/api/teams/${key}`, key, { method: "DELETE" })).status).toBe(200);
    expect((await call(team.GET, `/api/teams/${key}`, key)).status).toBe(404);
  });
});

describe("sample participants and the owner's names for members", () => {
  it("lets only the owner put sample participants on a team, and shows them to members", async () => {
    const { key, secret } = await makeTeam("user_owner1");
    current = "user_mem1";
    await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: { k: secret } });
    expect((await call(team.PATCH, `/api/teams/${key}`, key, { method: "PATCH", body: { samples: ["A"] } })).status).toBe(403);
    current = "user_out1";
    expect((await call(team.PATCH, `/api/teams/${key}`, key, { method: "PATCH", body: { samples: ["A"] } })).status).toBe(404);

    current = "user_owner1";
    const set = await call(team.PATCH, `/api/teams/${key}`, key, { method: "PATCH", body: { samples: ["A", "B", "A", "not an alias!", 7] } });
    expect(set.body.samples).toEqual(["A", "B"]);
    // The invite link is untouched by this.
    expect((await call(team.GET, `/api/teams/${key}`, key)).body.invite_url).toContain(secret);
    const list = (await (await teams.GET()).json()) as { teams: { samples: number; people: number }[] };
    expect(list.teams[0]).toEqual(expect.objectContaining({ samples: 2, people: 2 }));

    current = "user_mem1";
    expect((await call(team.GET, `/api/teams/${key}`, key)).body.samples).toEqual(["A", "B"]);
    current = "user_owner1";
    expect((await call(team.PATCH, `/api/teams/${key}`, key, { method: "PATCH", body: { samples: [] } })).body.samples).toEqual([]);
  });

  it("keeps a nickname in the owner's own record and away from everyone else", async () => {
    const { key, secret } = await makeTeam("user_owner1");
    current = "user_mem1";
    await call(join.POST, `/api/teams/${key}/join`, key, { method: "POST", body: { k: secret } });
    const teamId = teamIdOf(key)!;
    const a = nicknameId("sample", "A", teamId)!;
    const max = nicknameId("member", "user_mem1", teamId)!;

    // A member cannot name people on a team they do not own.
    expect((await name({ id: a, name: "Robin" })).status).toBe(403);
    current = null;
    expect((await name({ id: a, name: "Robin" })).status).toBe(401);

    current = "user_owner1";
    expect((await name({ id: "s:A@nope", name: "Robin" })).status).toBe(400);
    expect((await name({ id: a, name: "   " })).status).toBe(400);
    expect((await name({ id: a, name: "  Robin <b>the</b>\n  first  " })).status).toBe(200);
    const saved = (await (await name({ id: max, name: "Night lead" })).json()) as { nicknames: Record<string, string> };
    expect(saved.nicknames[a]).not.toMatch(/[<>\n]/);
    expect(saved.nicknames[max]).toBe("Night lead");
    expect(((await (await account.GET()).json()) as { nicknames: Record<string, string> }).nicknames).toEqual(saved.nicknames);

    // Nothing about the names reaches the team or another member's account.
    current = "user_mem1";
    const seen = JSON.stringify([(await call(team.GET, `/api/teams/${key}`, key)).body, await (await account.GET()).json()]);
    expect(seen).not.toContain("Robin");
    expect(seen).not.toContain("Night lead");
    expect(users.get("user_mem1")!.privateMetadata.fm_nicknames).toBeUndefined();

    // Removing a name really removes it.
    current = "user_owner1";
    const after = (await (await name({ id: a, name: null })).json()) as { nicknames: Record<string, string> };
    expect(after.nicknames).toEqual({ [max]: "Night lead" });
    expect(users.get("user_owner1")!.privateMetadata.fm_nicknames).toEqual({ [max]: "Night lead" });
  });
});

describe("linking a band by verified email", () => {
  const orgMembers = [
    { id: "sb-1", email: "Max@Example.com" },
    { id: "sb-2", email: "victim@example.com" },
  ];
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ users: orgMembers, pagination: { available_pages: 1 } }), { status: 200 })));
  });

  it("links the member whose email the person has verified", async () => {
    current = "user_mem1";
    const res = await linkRoute.POST();
    expect(res.status).toBe(200);
    expect(users.get("user_mem1")!.privateMetadata.fm_sensorbio).toMatchObject({ method: "email", user_id: "sb-1" });
    const me = (await (await account.GET()).json()) as Record<string, unknown>;
    expect(me.link).toMatchObject({ method: "email" });
    // The Sensor Bio id stays on the server.
    expect(JSON.stringify(me)).not.toContain("sb-1");
    expect((await linkRoute.DELETE()).status).toBe(200);
    expect(users.get("user_mem1")!.privateMetadata.fm_sensorbio).toBeUndefined();
  });

  it("refuses an email that was typed but never verified", async () => {
    addUser("user_fake1", "Mallory", "victim@example.com", false);
    current = "user_fake1";
    expect((await linkRoute.POST()).status).toBe(400);
    expect(users.get("user_fake1")!.privateMetadata.fm_sensorbio).toBeUndefined();
  });

  it("says so when no member matches", async () => {
    current = "user_out1";
    expect((await linkRoute.POST()).status).toBe(404);
  });
});
