// "Say or type a plan": turns a short plan in plain words into timed items.
//
// GET  /api/plan   {"enabled": true, "model": true|false}: the route always answers; "model"
//                  says whether Groq reads the words or only the built-in parser does.
// POST /api/plan   {"text": "gym at 6, study 9 to 11, sleep by 1"}
//                  -> {"events": [{"label", "start_min", "end_min", "sleep"?}], "source": "model" | "parser"}
//                  start_min and end_min are minutes from midnight; past 1440 means after midnight.
//
// The model only reads times and names out of the words. What comes back is checked and
// trimmed (lib/plan.ts), and the page then checks the items with its own rules, exactly like
// calendar events: nothing here decides a state, a score or what counts as a tired hour.
// Nothing is stored and the text is never logged. Settings, server only: GROQ_API_KEY.

import { NextResponse } from "next/server";
import { buildPlanMessages, cleanPlanText, extractJsonArray, parsePlanText, PLAN_LIMITS, validatePlanEvents, type PlanEvent } from "@/lib/plan";
import { askGroq, GroqError, groqConfigured } from "@/lib/server/groq";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const json = (body: unknown, status = 200, extra?: Record<string, string>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...extra } });

// In memory, per server instance: slows misuse and protects the quota. Same sizes as /api/chat.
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

const shape = (events: PlanEvent[], source: "model" | "parser") =>
  json({ events: events.map((e) => ({ label: e.label, start_min: e.startMin, end_min: e.endMin, ...(e.sleep ? { sleep: true } : {}) })), source });

export function GET() {
  return json({ enabled: true, model: groqConfigured() });
}

export async function POST(req: Request) {
  const raw = await req.text().catch(() => "");
  if (raw.length > PLAN_LIMITS.bodyBytes) return json({ error: "plan_too_long", message: "That plan is too long." }, 413);
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    /* handled below */
  }
  const text = cleanPlanText((body as { text?: unknown } | null)?.text);
  if (!text) return json({ error: "plan_invalid", message: `Type a short plan, up to ${PLAN_LIMITS.textChars} characters.` }, 400);

  const who = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!allow(who)) return json({ error: "plan_slow_down", message: "That is a lot of plans. Try again in a minute." }, 429, { "Retry-After": "60" });

  if (groqConfigured()) {
    try {
      const { answer } = await askGroq(buildPlanMessages(text));
      const events = validatePlanEvents(extractJsonArray(answer));
      if (events.length > 0) return shape(events, "model");
    } catch (e) {
      // Only Groq's status and error code are logged: never the plan or the key.
      console.error("plan model failed", e instanceof GroqError ? `${e.code} ${e.status}` : "error");
    }
  }
  return shape(parsePlanText(text), "parser");
}
