// PUT /api/me/age: save or clear the signed-in person's age.
//
// The age is kept in the person's private account record and is only ever read back by
// that person. It arrives in the request body, never in the address, and is not logged.

import { AGE_MAX, AGE_MIN, parseAge } from "@/lib/age";
import { handle, HttpError, json, requireUser, saveMeta } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function PUT(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { age?: unknown } | null;
    if (!body || !("age" in body)) throw new HttpError(400, "age_missing", "Send an age, or null to clear it.");
    if (body.age === null) {
      await saveMeta(client, userId, { fm_age: null });
      return json({ age: null });
    }
    const age = parseAge(body.age);
    if (age === null) throw new HttpError(400, "age_invalid", `Enter a whole number of years from ${AGE_MIN} to ${AGE_MAX}.`);
    await saveMeta(client, userId, { fm_age: age });
    return json({ age });
  });
}
