// PUT /api/me/mode: save the signed-in person's choice of Personal, Team or Both.
//
// The choice only decides which pages and sections the site shows that person. It is kept in
// their private account record and read back only by them.

import { parseMode } from "@/lib/mode";
import { handle, HttpError, json, requireUser, saveMeta } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function PUT(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { mode?: unknown } | null;
    if (!body || !("mode" in body)) throw new HttpError(400, "mode_missing", "Send a mode: personal, team or both. Send null to clear it.");
    if (body.mode === null) {
      await saveMeta(client, userId, { fm_mode: null });
      return json({ mode: null });
    }
    const mode = parseMode(body.mode);
    if (mode === null) throw new HttpError(400, "mode_invalid", "The mode must be personal, team or both.");
    await saveMeta(client, userId, { fm_mode: mode });
    return json({ mode });
  });
}
