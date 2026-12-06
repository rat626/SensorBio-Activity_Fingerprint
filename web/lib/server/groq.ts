// Calls Groq's OpenAI-compatible chat API. The key stays on the server.

const BASE = "https://api.groq.com/openai/v1";
/**
 * General chat models in Groq's production list (console.groq.com/docs/models, checked
 * Dec 2026), in the order we prefer them. Which of them a key may use depends on the
 * account, so the list the key can see is asked for and the first match is used.
 * GROQ_MODEL overrides all of this.
 */
export const PREFERRED_MODELS = ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.1-8b-instant"];
export const DEFAULT_MODEL = PREFERRED_MODELS[0];

export class GroqError extends Error {
  constructor(
    public status: number,
    public code: "busy" | "refused" | "unreachable" | "empty",
    /** Groq's own error code, such as model_not_found. Never the request or the key. */
    public detail?: string,
  ) {
    super(code);
  }
}

export const groqConfigured = () => !!process.env.GROQ_API_KEY;
const pinned = () => (process.env.GROQ_MODEL ?? "").trim();

let available: { at: number; ids: string[] } | null = null;
const LIST_MS = 30 * 60_000;

/** The model ids this key can use, asked for at most every half hour. Empty when the list cannot be read. */
async function listModels(fetcher: typeof fetch): Promise<string[]> {
  if (available && Date.now() - available.at < LIST_MS) return available.ids;
  try {
    const res = await fetcher(`${BASE}/models`, {
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { data?: { id?: string; active?: boolean }[] } | null;
    const ids = (data?.data ?? []).filter((m) => m.id && m.active !== false).map((m) => m.id as string);
    if (ids.length) available = { at: Date.now(), ids };
    return ids;
  } catch {
    return [];
  }
}

/** The models to try, best first. */
export async function modelsToTry(fetcher: typeof fetch = fetch): Promise<string[]> {
  if (pinned()) return [pinned()];
  const ids = await listModels(fetcher);
  const usable = PREFERRED_MODELS.filter((m) => ids.includes(m));
  return usable.length ? usable : PREFERRED_MODELS;
}

async function askOne(model: string, messages: { role: string; content: string }[], fetcher: typeof fetch): Promise<string> {
  // The gpt-oss models think before they answer and that thinking counts against the cap.
  const thinks = model.startsWith("openai/gpt-oss");
  let res: Response;
  try {
    res = await fetcher(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: thinks ? 1200 : 350 }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new GroqError(502, "unreachable");
  }
  if (res.status === 429 || res.status === 503) throw new GroqError(res.status, "busy");
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: { code?: string; type?: string } } | null;
    throw new GroqError(res.status, "refused", String(err?.error?.code ?? err?.error?.type ?? "").slice(0, 60));
  }
  const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
  const answer = data?.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new GroqError(502, "empty");
  return answer.slice(0, 2000);
}

/**
 * Asks the first model that works. A model the key cannot use (404, or a 400 that names the
 * model) moves on to the next one. A busy answer or anything else stops.
 */
export async function askGroq(messages: { role: string; content: string }[], fetcher: typeof fetch = fetch): Promise<{ answer: string; model: string }> {
  const models = await modelsToTry(fetcher);
  let last: GroqError = new GroqError(502, "refused");
  for (const model of models) {
    try {
      return { answer: await askOne(model, messages, fetcher), model };
    } catch (e) {
      if (!(e instanceof GroqError)) throw e;
      last = e;
      const wrongModel = e.code === "refused" && (e.status === 404 || /model/.test(e.detail ?? ""));
      if (!wrongModel && e.code !== "empty") throw e;
    }
  }
  throw last;
}

/** For the server log when a call fails: which models the key can see. Ids only. */
export async function visibleModels(): Promise<string> {
  const ids = await listModels(fetch);
  return ids.length ? ids.slice(0, 40).join(",") : "list unavailable";
}
