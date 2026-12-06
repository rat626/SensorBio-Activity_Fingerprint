// POST   /api/sensorbio/link: link by an email the person has already verified at sign-up.
// DELETE /api/sensorbio/link: forget the link (and any stored token).

import { handle, json, requireUser, saveMeta } from "@/lib/server/account";
import { linkByVerifiedEmail } from "@/lib/server/link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST() {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const user = await client.users.getUser(userId);
    const link = await linkByVerifiedEmail(client, user);
    return json({ link: { method: link.method, linked_at: link.linked_at } });
  });
}

export function DELETE() {
  return handle(async () => {
    const { userId, client } = await requireUser();
    await saveMeta(client, userId, { fm_sensorbio: null });
    return json({ link: null });
  });
}
