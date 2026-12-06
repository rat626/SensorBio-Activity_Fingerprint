// GET /api/sensorbio/connect: sends the signed-in person to Sensor Bio's own sign-in
// page. They approve access there; the site never sees their Sensor Bio password.

import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { AUTH_ON } from "@/lib/server/account";
import { authorizeUrl, oauthConfigured } from "@/lib/server/link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  if (!AUTH_ON || !oauthConfigured()) return NextResponse.redirect(`${origin}/account?link=unavailable`);
  const { userId } = await auth();
  if (!userId) return NextResponse.redirect(`${origin}/sign-in?redirect_url=${encodeURIComponent("/account")}`);
  const state = randomBytes(18).toString("base64url");
  const res = NextResponse.redirect(authorizeUrl(origin, state));
  // The state comes back on the callback and must match this cookie, so a link started
  // by someone else cannot be finished in this person's session.
  res.cookies.set("fm_sb_state", `${state}.${userId}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/sensorbio", maxAge: 600 });
  return res;
}
