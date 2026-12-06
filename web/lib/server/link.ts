// How a signed-in person's Sensor Bio band is linked, and how to read it.
//
// Two ways, in order of preference:
//   1. "Sign in with Sensor Bio" (OAuth). The person approves access on Sensor Bio's
//      own page and the site gets a token that reads only their data. Needs
//      SENSORBIO_CLIENT_ID and SENSORBIO_CLIENT_SECRET.
//   2. Verified email. The site looks for an organization member whose email equals an
//      address the person has already proved they own at sign-up. The person never types
//      an email here, so nobody can claim someone else's band. Needs SENSORBIO_API_KEY.

import type { User } from "@clerk/nextjs/server";
import { HttpError, metaOf, saveMeta, verifiedEmails, type SbLink } from "./account";
import { listUsers, type SbAuth } from "./sensorbio";

const AUTH_HOST = "https://auth.sensorbio.com";

export const oauthConfigured = () => !!process.env.SENSORBIO_CLIENT_ID && !!process.env.SENSORBIO_CLIENT_SECRET;
export const emailLinkConfigured = () => !!process.env.SENSORBIO_API_KEY;

/** The registered callback. Sensor Bio allows one exact URL per application. */
export const redirectUri = (origin: string) => process.env.SENSORBIO_REDIRECT_URI || `${origin}/api/sensorbio/callback`;

export function authorizeUrl(origin: string, state: string): string {
  const qs = new URLSearchParams({ response_type: "code", client_id: process.env.SENSORBIO_CLIENT_ID ?? "", redirect_uri: redirectUri(origin), state });
  return `${AUTH_HOST}/authorize?${qs}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number };

/** Expiry from the token itself: the docs say expires_in is wrong and the JWT lasts 6 hours. */
function jwtExp(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    if (typeof payload.exp === "number") return payload.exp;
  } catch {
    /* not a readable JWT */
  }
  return Math.floor(Date.now() / 1000) + 3000;
}

async function tokenRequest(form: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(`${AUTH_HOST}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...form, client_id: process.env.SENSORBIO_CLIENT_ID ?? "", client_secret: process.env.SENSORBIO_CLIENT_SECRET ?? "" }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new HttpError(502, "sensorbio_token_failed", "Sensor Bio did not accept the sign-in. Try linking again.");
  return (await res.json()) as TokenResponse;
}

export async function exchangeCode(code: string, origin: string): Promise<SbLink> {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) });
  if (!t.access_token || !t.refresh_token) throw new HttpError(502, "sensorbio_token_failed", "Sensor Bio did not return a token. Try linking again.");
  return { method: "oauth", refresh_token: t.refresh_token, access_token: t.access_token, access_exp: jwtExp(t.access_token), linked_at: new Date().toISOString() };
}

type Clerk = Parameters<typeof saveMeta>[0];

/** Finds the organization member whose email is one this person has verified. */
export async function linkByVerifiedEmail(client: Clerk, user: User): Promise<SbLink> {
  const key = process.env.SENSORBIO_API_KEY;
  if (!key) throw new HttpError(503, "link_not_configured", "Linking by email is not set up on this deployment.");
  const mine = verifiedEmails(user);
  if (mine.length === 0) throw new HttpError(400, "no_verified_email", "Verify your email address first, then try again.");
  const members = await listUsers(key);
  const match = members.find((m) => m.email && mine.includes(m.email.trim().toLowerCase()));
  if (!match) {
    throw new HttpError(404, "no_matching_member", "No Sensor Bio member in this organization uses the email you signed up with. Sign up here with the same email as your Sensor Bio account.");
  }
  const link: SbLink = { method: "email", user_id: match.id, linked_at: new Date().toISOString() };
  await saveMeta(client, user.id, { fm_sensorbio: link });
  return link;
}

/** Turns a stored link into something the API client can read with, refreshing the token when it is close to expiry. */
export async function accessFor(client: Clerk, user: User): Promise<{ auth: SbAuth; cacheKey: string } | null> {
  const link = metaOf(user).fm_sensorbio;
  if (!link) return null;
  if (link.method === "email") {
    const key = process.env.SENSORBIO_API_KEY;
    if (!key) return null;
    return { auth: { kind: "org", key, userId: link.user_id }, cacheKey: user.id };
  }
  if (!oauthConfigured()) return null;
  const nowS = Math.floor(Date.now() / 1000);
  if (link.access_token && (link.access_exp ?? 0) - nowS > 120) return { auth: { kind: "bearer", token: link.access_token }, cacheKey: user.id };
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: link.refresh_token });
  if (!t.access_token) throw new HttpError(502, "sensorbio_token_failed", "The Sensor Bio link has expired. Link your band again.");
  const next: SbLink = { ...link, access_token: t.access_token, access_exp: jwtExp(t.access_token), refresh_token: t.refresh_token ?? link.refresh_token };
  await saveMeta(client, user.id, { fm_sensorbio: next });
  return { auth: { kind: "bearer", token: t.access_token }, cacheKey: user.id };
}
