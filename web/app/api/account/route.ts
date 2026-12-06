// GET /api/account: who is signed in, how their band is linked, and their teams.
// Tokens and Sensor Bio ids never leave the server.

import { auth, clerkClient } from "@clerk/nextjs/server";
import { AUTH_ON, displayName, handle, json, metaOf } from "@/lib/server/account";
import { parseAge } from "@/lib/age";
import { parseDismissed } from "@/lib/dismiss";
import { parseNicknames } from "@/lib/nicknames";
import { parseRatings } from "@/lib/rating";
import { parseMode } from "@/lib/mode";
import { emailLinkConfigured, oauthConfigured } from "@/lib/server/link";
import { teamsFor } from "@/lib/server/teamList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return handle(async () => {
    const can = { oauth: oauthConfigured(), email: emailLinkConfigured() };
    if (!AUTH_ON) return json({ auth: false, signedIn: false, can });
    const { userId } = await auth();
    if (!userId) return json({ auth: true, signedIn: false, can });
    const client = await clerkClient();
    const user = await client.users.getUser(userId);
    const link = metaOf(user).fm_sensorbio;
    const { teams, invites } = await teamsFor(client, user);
    return json({
      auth: true,
      signedIn: true,
      name: displayName(user),
      link: link ? { method: link.method, linked_at: link.linked_at } : null,
      age: parseAge(metaOf(user).fm_age),
      mode: parseMode(metaOf(user).fm_mode),
      dismissed: parseDismissed(metaOf(user).fm_dismissed),
      ratings: parseRatings(metaOf(user).fm_ratings),
      nicknames: parseNicknames(metaOf(user).fm_nicknames),
      can,
      teams,
      invites,
    });
  });
}
