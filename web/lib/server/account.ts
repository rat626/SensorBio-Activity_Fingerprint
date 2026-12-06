// Server-only helpers for the signed-in person, their Sensor Bio link and their teams.
//
// Storage: there is no database yet. Everything is kept in Clerk's private user
// metadata, which only the server can read or write:
//   fm_sensorbio  how this person's band is linked
//   fm_teams      teams this person owns (name, invite secret, member ids)
//   fm_member_of  keys of teams this person joined
//   fm_invites    keys of teams this person was invited to and has not answered
//   fm_calendar   the calendar address this person linked (a secret: never sent back to the browser)
//   fm_age        this person's age in years, if they gave it (only the Active heart-rate line uses it)
//   fm_mode       how this person uses the site: "personal", "team" or "both" (lib/mode.ts)
//   fm_dismissed  ids of flagged Body signals events this person dismissed (lib/dismiss.ts)
//   fm_nicknames  names this person gave to members of teams they own, for their eyes only (lib/nicknames.ts)
//   fm_ratings    this person's self-ratings of sleepiness, with the prediction for the same hour (lib/rating.ts)

import { randomBytes, timingSafeEqual } from "node:crypto";
import { auth, clerkClient } from "@clerk/nextjs/server";
import type { User } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

export const AUTH_ON = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Runs a route body and turns thrown errors into JSON answers. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
    console.error("route failed", e instanceof Error ? e.message : e);
    return json({ error: "server_error", message: "Something went wrong on the server." }, 500);
  }
}

type Clerk = Awaited<ReturnType<typeof clerkClient>>;

export async function requireUser(): Promise<{ userId: string; client: Clerk }> {
  if (!AUTH_ON) throw new HttpError(503, "auth_not_configured", "Sign-in is not set up on this deployment.");
  const { userId } = await auth();
  if (!userId) throw new HttpError(401, "signed_out", "Sign in first.");
  return { userId, client: await clerkClient() };
}

export type SbLink =
  | { method: "oauth"; refresh_token: string; access_token?: string; access_exp?: number; linked_at: string }
  | { method: "email"; user_id: string; linked_at: string };

export interface TeamRecord {
  id: string;
  name: string;
  secret: string;
  created_at: string;
  /** User ids of members, not counting the owner. */
  members: string[];
  /** Email addresses invited and not yet joined, lower case. */
  invited: string[];
  /** Aliases of sample participants the owner added, for a demo. They are public sample data, not accounts. */
  samples?: string[];
}

/** A linked calendar. `url` is a secret that lets anyone read the calendar. */
export interface CalendarLink {
  url: string;
  host: string;
  linked_at: string;
}

export interface Meta {
  fm_sensorbio?: SbLink | null;
  fm_calendar?: CalendarLink | null;
  fm_age?: number | null;
  fm_mode?: "personal" | "team" | "both" | null;
  fm_dismissed?: string[];
  fm_ratings?: unknown[];
  fm_nicknames?: Record<string, string> | null;
  fm_teams?: TeamRecord[];
  fm_member_of?: string[];
  fm_invites?: string[];
}

export const metaOf = (user: User): Meta => (user.privateMetadata ?? {}) as Meta;

export async function saveMeta(client: Clerk, userId: string, patch: Partial<Meta>): Promise<void> {
  // Clerk merges this into the stored metadata; a null value removes the key.
  await client.users.updateUserMetadata(userId, { privateMetadata: patch as Record<string, unknown> });
}

export function displayName(user: User): string {
  const full = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  if (full) return full;
  if (user.username) return user.username;
  const email = user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress;
  return email ? email.split("@")[0] : "Member";
}

/** Email addresses this person has proved they own, lower case. */
export function verifiedEmails(user: User): string[] {
  return user.emailAddresses.filter((e) => e.verification?.status === "verified").map((e) => e.emailAddress.trim().toLowerCase());
}

// ---------- Teams ----------

const KEY_RE = /^([A-Za-z0-9]+)-([a-f0-9]{12})$/;

export const teamKey = (ownerId: string, teamId: string) => `${ownerId.replace(/^user_/, "")}-${teamId}`;

export function parseTeamKey(key: string): { ownerId: string; teamId: string } {
  const m = KEY_RE.exec(key);
  if (!m) throw new HttpError(404, "team_not_found", "That team does not exist.");
  return { ownerId: `user_${m[1]}`, teamId: m[2] };
}

export const newTeamId = () => randomBytes(6).toString("hex");
export const newSecret = () => randomBytes(18).toString("base64url");

export function secretMatches(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export interface LoadedTeam {
  key: string;
  ownerId: string;
  owner: User;
  team: TeamRecord;
  /** Every team the owner has, so the list can be saved back whole. */
  all: TeamRecord[];
}

export async function loadTeam(client: Clerk, key: string): Promise<LoadedTeam> {
  const { ownerId, teamId } = parseTeamKey(key);
  let owner: User;
  try {
    owner = await client.users.getUser(ownerId);
  } catch {
    throw new HttpError(404, "team_not_found", "That team does not exist.");
  }
  const all = metaOf(owner).fm_teams ?? [];
  const team = all.find((t) => t.id === teamId);
  if (!team) throw new HttpError(404, "team_not_found", "That team does not exist.");
  return { key, ownerId, owner, team, all };
}

export async function saveTeam(client: Clerk, loaded: LoadedTeam, next: TeamRecord | null): Promise<void> {
  const all = loaded.all.filter((t) => t.id !== loaded.team.id);
  if (next) all.push(next);
  await saveMeta(client, loaded.ownerId, { fm_teams: all });
}

export const roleIn = (loaded: LoadedTeam, userId: string): "owner" | "member" | null =>
  loaded.ownerId === userId ? "owner" : loaded.team.members.includes(userId) ? "member" : null;

export function requireMember(loaded: LoadedTeam, userId: string): "owner" | "member" {
  const role = roleIn(loaded, userId);
  // Same answer as a missing team, so a stranger cannot probe which keys exist.
  if (!role) throw new HttpError(404, "team_not_found", "That team does not exist.");
  return role;
}

export const MAX_TEAMS_OWNED = 10;
export const MAX_TEAM_MEMBERS = 50;
