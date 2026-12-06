// The iPhone app signs in with Clerk's iOS SDK and sends the session token as
// "Authorization: Bearer <token>". These tests check two things without any real account:
//   1. /api/app/config can only ever hand out a publishable key.
//   2. The installed Clerk library accepts a session token sent in that header (no cookie,
//      no Origin header, no azp claim), and turns down a token it did not sign.
// The keys below are made up for the test and are thrown away afterwards.

import { generateKeyPairSync, createSign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createClerkClient } from "@clerk/backend";
import { appConfig } from "../lib/server/appConfig";

describe("appConfig", () => {
  it("is off and empty when either Clerk key is missing", () => {
    expect(appConfig({})).toEqual({ auth: false, clerk_publishable_key: null });
    expect(appConfig({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_abc" })).toEqual({ auth: false, clerk_publishable_key: null });
    expect(appConfig({ CLERK_SECRET_KEY: "sk_test_abc" })).toEqual({ auth: false, clerk_publishable_key: null });
  });

  it("gives the publishable key when accounts are on, and nothing else", () => {
    const out = appConfig({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: " pk_test_Zm9vLmNsZXJrLmFjY291bnRzLmRldiQ ", CLERK_SECRET_KEY: "sk_test_secret", GROQ_API_KEY: "x", SENSORBIO_API_KEY: "y" });
    expect(out).toEqual({ auth: true, clerk_publishable_key: "pk_test_Zm9vLmNsZXJrLmFjY291bnRzLmRldiQ" });
    expect(JSON.stringify(out)).not.toContain("sk_test");
  });

  it("never sends a value that is not shaped like a publishable key", () => {
    // Someone pasting the secret key into the publishable setting must not leak it.
    expect(appConfig({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "sk_test_secret", CLERK_SECRET_KEY: "sk_test_secret" })).toEqual({ auth: false, clerk_publishable_key: null });
  });
});

const b64 = (v: object | string) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

// Clerk marks its ordinary session tokens with this value in the token's header. The installed
// library only signs a person in from a token that carries it, so a token made from a
// "JWT template" does not work: the app must ask for the plain session token.
const SESSION_CATEGORY = "cl_B7d4PD111AAA";

function sessionToken(privateKey: string, claims: Record<string, unknown> = {}, cat: string | null = SESSION_CATEGORY): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT", kid: "test", ...(cat ? { cat } : {}) });
  const body = b64({ iss: "https://foo.clerk.accounts.dev", sub: "user_test123", sid: "sess_test123", iat: now - 5, nbf: now - 5, exp: now + 60, v: 2, ...claims });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}

describe("a session token sent by the app in the Authorization header", () => {
  const ours = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const theirs = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const clerk = createClerkClient({ secretKey: "sk_test_notreal", publishableKey: "pk_test_Zm9vLmNsZXJrLmFjY291bnRzLmRldiQ", jwtKey: ours.publicKey });
  const ask = (token: string) => clerk.authenticateRequest(new Request("https://fatigue-map-gamma.vercel.app/api/account", { headers: { Authorization: `Bearer ${token}` } }));

  it("is accepted with no cookie, no Origin and no azp claim", async () => {
    const state = await ask(sessionToken(ours.privateKey));
    expect(state.isAuthenticated).toBe(true);
    expect(state.toAuth()?.userId).toBe("user_test123");
  });

  it("is turned down when someone else signed it", async () => {
    const state = await ask(sessionToken(theirs.privateKey));
    expect(state.isAuthenticated).toBe(false);
  });

  it("is turned down when it is not a plain session token", async () => {
    const state = await ask(sessionToken(ours.privateKey, {}, null));
    expect(state.isAuthenticated).toBe(false);
  });

  it("is turned down once it has expired", async () => {
    const past = Math.floor(Date.now() / 1000) - 3600;
    const state = await ask(sessionToken(ours.privateKey, { iat: past - 60, nbf: past - 60, exp: past }));
    expect(state.isAuthenticated).toBe(false);
  });
});
