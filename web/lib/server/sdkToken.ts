// Mints the single-use Sensor Bio SDK token the phone app hands to the SDK when it pairs a
// band over Bluetooth (developers.sensorbio.com/sdk/ios, "Minting SDK tokens: your backend").
//
// The SDK Key never leaves the server. A token lets its holder register or sign in one user
// in the organization within five minutes, so the route that hands them out is locked: the
// caller must send the pairing code set in SDK_PAIRING_CODE. Sensor Bio's guidance is to mint
// only for a user your own sign-in has identified; the app has no sign-in, so a shared code
// typed once into the app stands in for it. That is weaker, and is said so in the README.

import { createHash, timingSafeEqual } from "node:crypto";
import { h2Post, type H2Answer } from "./h2";

const DEFAULT_HOST = "api.sensorbio.com";
const TOKEN_PATH = "/sdk/v1/token";
export const MIN_CODE_LENGTH = 8;

export class SdkTokenError extends Error {
  constructor(
    /** Sensor Bio's HTTP status, or 0 when it could not be reached. */
    public upstream: number,
  ) {
    super("sdk_token_failed");
  }
}

const key = () => (process.env.SENSORBIO_SDK_KEY ?? "").trim();
const code = () => (process.env.SDK_PAIRING_CODE ?? "").trim();

/** Why the route is off, or null when it can be used. Never says anything about the values. */
export function sdkSetupProblem(): string | null {
  if (!key()) return "The SDK key is not set on this deployment.";
  if (!code()) return "The pairing code is not set on this deployment.";
  if (code().length < MIN_CODE_LENGTH) return `The pairing code on this deployment is shorter than ${MIN_CODE_LENGTH} characters, so pairing is switched off.`;
  return null;
}

/** Compares in constant time, on hashes so that length does not leak either. */
export function codeMatches(given: string | null | undefined): boolean {
  if (!given || !code()) return false;
  const a = createHash("sha256").update(given.trim()).digest();
  const b = createHash("sha256").update(code()).digest();
  return timingSafeEqual(a, b);
}

/** Only Sensor Bio's own hosts may be named in SENSORBIO_SDK_HOST (for example the staging API). */
function host(): string {
  const h = (process.env.SENSORBIO_SDK_HOST ?? "").trim().toLowerCase();
  return /^([a-z0-9-]+\.)*sensorbio\.com$/.test(h) ? h : DEFAULT_HOST;
}

export interface SdkToken {
  sdk_token: string;
  organization_id: string;
  /** When the token stops working, if Sensor Bio said. Otherwise null: the documented default is five minutes. */
  expires_at: string | null;
}

export async function mintSdkToken(post: (origin: string, path: string, headers: Record<string, string>, body: string) => Promise<H2Answer> = h2Post): Promise<SdkToken> {
  let res: H2Answer;
  try {
    res = await post(`https://${host()}`, TOKEN_PATH, { authorization: `SDKKey ${key()}`, "content-type": "application/json", accept: "application/json" }, "{}");
  } catch {
    throw new SdkTokenError(0);
  }
  if (res.status < 200 || res.status >= 300) throw new SdkTokenError(res.status);
  let data: { sdk_token?: unknown; organization_id?: unknown; expires_at?: unknown } | null = null;
  try {
    data = JSON.parse(res.body);
  } catch {
    /* handled below */
  }
  if (typeof data?.sdk_token !== "string" || typeof data.organization_id !== "string") throw new SdkTokenError(res.status);
  return { sdk_token: data.sdk_token, organization_id: data.organization_id, expires_at: typeof data.expires_at === "string" ? data.expires_at : null };
}
