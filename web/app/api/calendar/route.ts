// Linking a calendar by its address (an .ics subscription link) instead of uploading a file.
//
//   POST   { url }  check the address, fetch the calendar and answer with its events.
//                   Signed in: the address is saved to the account. Signed out: nothing is
//                   kept on the server, and the browser sends the address again next visit.
//   GET             signed in with a saved address: fetch it again and answer with the events.
//   DELETE          signed in: forget the saved address.
//
// The address lets anyone read the calendar, so it is never logged and never sent back.

import { auth, clerkClient } from "@clerk/nextjs/server";
import { AUTH_ON, HttpError, handle, json, metaOf, saveMeta } from "@/lib/server/account";
import { loadFeed } from "@/lib/server/calendarFeed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A small brake on how often one visitor can make this server fetch an address. It is kept
// in memory, so it is per server instance: enough to slow down misuse, not a hard limit.
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 30;
const seen = new Map<string, number[]>();

function brake(req: Request, userId: string | null) {
  const who = userId ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const now = Date.now();
  const recent = (seen.get(who) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) throw new HttpError(429, "calendar_slow_down", "Too many calendar requests. Try again in a few minutes.");
  recent.push(now);
  seen.set(who, recent);
  if (seen.size > 5000) seen.clear();
}

async function signedInUser(): Promise<string | null> {
  if (!AUTH_ON) return null;
  return (await auth()).userId ?? null;
}

export function POST(req: Request) {
  return handle(async () => {
    const userId = await signedInUser();
    brake(req, userId);
    const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
    const feed = await loadFeed(body?.url);
    if (userId) {
      const client = await clerkClient();
      await saveMeta(client, userId, { fm_calendar: { url: feed.url, host: feed.host, linked_at: new Date().toISOString() } });
    }
    return json({ linked: true, host: feed.host, kept: userId ? "account" : "browser", events: feed.events });
  });
}

export function GET(req: Request) {
  return handle(async () => {
    const userId = await signedInUser();
    if (!userId) return json({ linked: false });
    const client = await clerkClient();
    const link = metaOf(await client.users.getUser(userId)).fm_calendar;
    if (!link) return json({ linked: false });
    brake(req, userId);
    try {
      const feed = await loadFeed(link.url);
      return json({ linked: true, host: link.host, kept: "account", events: feed.events });
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      // Still linked, but the calendar could not be read right now.
      return json({ linked: true, host: link.host, kept: "account", events: [], problem: e.message });
    }
  });
}

export function DELETE() {
  return handle(async () => {
    const userId = await signedInUser();
    if (userId) await saveMeta(await clerkClient(), userId, { fm_calendar: null });
    return json({ linked: false });
  });
}
