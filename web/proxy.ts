// Makes sign-in state available on the server for the routes listed at the bottom.
// It protects nothing by itself: each route checks who is asking. Without the Clerk keys
// it does nothing, and the site works as the public sample.

import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

const enabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;
const clerk = enabled ? clerkMiddleware() : null;

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  return clerk ? clerk(req, event) : NextResponse.next();
}

// Only the account, team and linking screens and their API routes go through sign-in.
// The public sample (home, team overview, replay, people, the sample personal map and the
// Live dot) never does, so it keeps working even if the sign-in service is slow or down.
export const config = {
  matcher: [
    "/account/:path*",
    "/teams/:path*",
    "/join/:path*",
    "/sign-in/:path*",
    "/sign-up/:path*",
    "/api/account",
    "/api/calendar",
    "/api/me/:path*",
    "/api/teams/:path*",
    "/api/sensorbio/:path*",
  ],
};
