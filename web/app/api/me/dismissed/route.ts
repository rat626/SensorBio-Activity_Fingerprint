// PUT /api/me/dismissed: remember, or forget, that the signed-in person dismissed one flagged
// event on a Body signals card ("This was exercise").
//
// Body: { id: "<alias>|<flag_key>", dismissed: true | false }. Answer: { dismissed: [ids] }.
// Only the id is kept, in the person's private account record. It arrives in the request
// body, never in the address, and is not logged. Dismissing changes nothing about the
// rules: the reading stays in the record, and a new event has a new key and flags again.

import { parseDismissed, parseDismissId, withDismissal } from "@/lib/dismiss";
import { handle, HttpError, json, metaOf, requireUser, saveMeta } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function PUT(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { id?: unknown; dismissed?: unknown } | null;
    const id = parseDismissId(body?.id);
    if (!id) throw new HttpError(400, "dismiss_invalid", "Send the id of the card to dismiss.");
    if (typeof body?.dismissed !== "boolean") throw new HttpError(400, "dismiss_missing", "Send dismissed: true to dismiss, or false to undo.");
    const before = parseDismissed(metaOf(await client.users.getUser(userId)).fm_dismissed);
    const next = withDismissal(before, id, body.dismissed);
    await saveMeta(client, userId, { fm_dismissed: next });
    return json({ dismissed: next });
  });
}
