// GET /api/sensorbio/callback: Sensor Bio sends the person back here with a code.
// The code is exchanged on the server and the tokens are stored in the person's
// private account data. Nothing is put in the URL or sent to the browser.

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { AUTH_ON, saveMeta } from "@/lib/server/account";
import { exchangeCode, oauthConfigured } from "@/lib/server/link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (result: string) => {
    const res = NextResponse.redirect(`${url.origin}/account?link=${result}`);
    res.cookies.set("fm_sb_state", "", { path: "/api/sensorbio", maxAge: 0 });
    return res;
  };
  if (!AUTH_ON || !oauthConfigured()) return back("unavailable");
  const { userId } = await auth();
  if (!userId) return NextResponse.redirect(`${url.origin}/sign-in?redirect_url=${encodeURIComponent("/account")}`);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = (await cookies()).get("fm_sb_state")?.value;
  if (url.searchParams.get("error") || !code) return back("denied");
  if (!state || !cookie || cookie !== `${state}.${userId}`) return back("mismatch");

  try {
    const link = await exchangeCode(code, url.origin);
    await saveMeta(await clerkClient(), userId, { fm_sensorbio: link });
    return back("ok");
  } catch {
    return back("failed");
  }
}
