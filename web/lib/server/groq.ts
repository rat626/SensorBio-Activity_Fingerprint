// Calls Groq's OpenAI-compatible chat API. The key stays on the server.

const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
/** A production general model on Groq (console.groq.com/docs/models, checked Dec 2026). GROQ_MODEL overrides it. */
export const DEFAULT_MODEL = "llama-3.3-70b-versatile";

export class GroqError extends Error {
  constructor(
    public status: number,
    public code: "busy" | "refused" | "unreachable" | "empty",
  ) {
    super(code);
  }
}

export const groqConfigured = () => !!process.env.GROQ_API_KEY;
export const groqModel = () => (process.env.GROQ_MODEL ?? "").trim() || DEFAULT_MODEL;

export async function askGroq(messages: { role: string; content: string }[], fetcher: typeof fetch = fetch): Promise<{ answer: string; model: string }> {
  const model = groqModel();
  let res: Response;
  try {
    res = await fetcher(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 350 }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new GroqError(502, "unreachable");
  }
  if (res.status === 429 || res.status === 503) throw new GroqError(res.status, "busy");
  if (!res.ok) throw new GroqError(res.status, "refused");
  const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
  const answer = data?.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new GroqError(502, "empty");
  return { answer: answer.slice(0, 2000), model };
}
