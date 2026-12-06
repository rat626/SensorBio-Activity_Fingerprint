// The phone app's way to get a single-use Sensor Bio SDK token for Bluetooth pairing.
//
// GET  /api/sdk/token   {"enabled": true|false}
// POST /api/sdk/token   header x-pairing-code: <code>, no body
//                       -> {"sdk_token", "organization_id", "expires_at"}
//
// Settings, server only: SENSORBIO_SDK_KEY (the organization's SDK Key) and SDK_PAIRING_CODE
// (8 characters or more, typed once into the app). Without both the route answers 503.
// Optional SENSORBIO_SDK_HOST (a sensorbio.com host, for a staging key).
//
// A token lets its holder register or sign in one user in the organization, so this is not a
// public route: the pairing code is checked before anything is asked of Sensor Bio, every
// attempt counts against a tight limit, and a fresh token is minted each time and never cached.
// The key, the code and the token are never logged.

import { NextResponse } from "next/server";
import { codeMatches, mintSdkToken, SdkTokenError, sdkSetupProblem } from "@/lib/server/sdkToken";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

const json = (body: unknown, status = 200, extra?: Record<string, string>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });

// In memory, so per server instance: a brake on guessing the code and on minting, not a hard limit.
const MINUTE = 60_000;
const PER_VISITOR_PER_MINUTE = 5;
const OVERALL_PER_HOUR = 30;
const seen = new Map<string, number[]>();
let overall: number[] = [];

function allow(who: string, now = Date.now()): boolean {
  overall = overall.filter((t) => now - t < 60 * MINUTE);
  const mine = (seen.get(who) ?? []).filter((t) => now - t < MINUTE);
  if (overall.length >= OVERALL_PER_HOUR || mine.length >= PER_VISITOR_PER_MINUTE) return false;
  mine.push(now);
  overall.push(now);
  seen.set(who, mine);
  if (seen.size > 5000) seen.clear();
  return true;
}

export function GET() {
  return json({ enabled: sdkSetupProblem() === null });
}

export async function POST(req: Request) {
  const problem = sdkSetupProblem();
  if (problem) return json({ error: "sdk_not_configured", message: problem }, 503);

  // Every attempt counts, right or wrong, so the code cannot be guessed quickly.
  const who = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!allow(who)) return json({ error: "sdk_slow_down", message: "Too many pairing attempts. Try again in a few minutes." }, 429, { "Retry-After": "60" });

  if (!codeMatches(req.headers.get("x-pairing-code"))) {
    return json({ error: "sdk_wrong_code", message: "The pairing code is missing or wrong." }, 401);
  }

  try {
    return json(await mintSdkToken());
  } catch (e) {
    const upstream = e instanceof SdkTokenError ? e.upstream : 0;
    console.error("sdk token failed", upstream || "unreachable");
    return json(
      {
        error: "sdk_upstream_failed",
        message: upstream ? `Sensor Bio refused to issue a pairing pass (status ${upstream}).` : "Sensor Bio could not be reached.",
        upstream_status: upstream || null,
      },
      502,
    );
  }
}
