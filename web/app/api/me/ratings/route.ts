// PUT    /api/me/ratings: add one self-rating of sleepiness for the signed-in person.
// DELETE /api/me/ratings: forget the ratings given on one page ({ who }).
//
// Body of PUT: { rating: { who, t, hour, felt, predicted } } (lib/rating.ts). Answer: { ratings: [...] }.
// Ratings are kept in the person's private account record and read back only by them.
// They arrive in the request body, never in the address, and are not logged.

import { parseRating, parseRatings, RATINGS_MAX } from "@/lib/rating";
import { handle, HttpError, json, metaOf, requireUser, saveMeta } from "@/lib/server/account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function PUT(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { rating?: unknown } | null;
    const rating = parseRating(body?.rating);
    if (!rating) throw new HttpError(400, "rating_invalid", "Send a rating from 1 to 9 with its time and hour.");
    const before = parseRatings(metaOf(await client.users.getUser(userId)).fm_ratings);
    const next = [...before, rating].slice(-RATINGS_MAX);
    await saveMeta(client, userId, { fm_ratings: next });
    return json({ ratings: next });
  });
}

export function DELETE(req: Request) {
  return handle(async () => {
    const { userId, client } = await requireUser();
    const body = (await req.json().catch(() => null)) as { who?: unknown } | null;
    if (typeof body?.who !== "string") throw new HttpError(400, "rating_who_missing", "Say whose page the ratings were given on.");
    const before = parseRatings(metaOf(await client.users.getUser(userId)).fm_ratings);
    const next = before.filter((r) => r.who !== body.who);
    await saveMeta(client, userId, { fm_ratings: next });
    return json({ ratings: next });
  });
}
