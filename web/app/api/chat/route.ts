// The "Ask about my day" assistant.
//
// GET  /api/chat   {"enabled": true|false}: whether the assistant is set up here.
// POST /api/chat   {"question", "context", "history"?} -> {"answer", "model"}
//
// The browser (or the phone app) sends a question with a small set of numbers the page has
// already worked out (lib/chat.ts). The server checks and trims them, adds the fixed rules,
// and asks Groq. Settings, server only: GROQ_API_KEY, and optionally GROQ_MODEL.
//
// Nothing here decides a state or a score, nothing is stored, and neither the question nor
// the answer is logged. It is open to signed-out visitors so the public sample works, so it
// has its own limits: a cap on the size of a request, on requests per visitor, and on
// requests overall.

import { NextResponse } from "next/server";
import { buildMessages, CHAT_LIMITS, parseChatRequest } from "@/lib/chat";
import { askGroq, GroqError, groqConfigured, visibleModels } from "@/lib/server/groq";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const json = (body: unknown, status = 200, extra?: Record<string, string>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });

// Kept in memory, so per server instance: enough to slow down misuse and protect the quota,
// not a hard limit.
const MINUTE = 60_000;
const PER_VISITOR_PER_MINUTE = 6;
const PER_VISITOR_PER_HOUR = 40;
const OVERALL_PER_MINUTE = 40;
const seen = new Map<string, number[]>();
let overall: number[] = [];

function allow(who: string, now = Date.now()): boolean {
  overall = overall.filter((t) => now - t < MINUTE);
  const mine = (seen.get(who) ?? []).filter((t) => now - t < 60 * MINUTE);
  if (overall.length >= OVERALL_PER_MINUTE || mine.length >= PER_VISITOR_PER_HOUR || mine.filter((t) => now - t < MINUTE).length >= PER_VISITOR_PER_MINUTE) return false;
  mine.push(now);
  overall.push(now);
  seen.set(who, mine);
  if (seen.size > 5000) seen.clear();
  return true;
}

export function GET() {
  return json({ enabled: groqConfigured() });
}

export async function POST(req: Request) {
  if (!groqConfigured()) return json({ error: "chat_not_configured", message: "The assistant is not set up on this deployment." }, 503);

  const raw = await req.text().catch(() => "");
  if (raw.length > CHAT_LIMITS.bodyBytes) return json({ error: "chat_too_long", message: "That request is too long." }, 413);
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    /* handled below */
  }
  const parsed = parseChatRequest(body);
  if (!parsed.ok) return json({ error: "chat_invalid", message: parsed.message }, 400);

  const who = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!allow(who)) return json({ error: "chat_slow_down", message: "That is a lot of questions. Try again in a minute." }, 429, { "Retry-After": "60" });

  try {
    return json(await askGroq(buildMessages(parsed.value)));
  } catch (e) {
    if (e instanceof GroqError && e.code === "busy") {
      return json({ error: "chat_busy", message: "The assistant is busy just now. Try again in a minute." }, 429, { "Retry-After": "60" });
    }
    // Only Groq's status, its error code and the model ids the key can see are logged: never
    // the question, the context or the key.
    console.error("chat failed", e instanceof GroqError ? `${e.code} ${e.status} ${e.detail ?? ""} models: ${await visibleModels()}` : "error");
    return json({ error: "chat_unavailable", message: "The assistant could not answer just now. The page's own numbers are unaffected." }, 502);
  }
}
