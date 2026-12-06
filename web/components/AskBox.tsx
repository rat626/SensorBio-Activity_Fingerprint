"use client";

import { useEffect, useState } from "react";
import { micLabel, useSpeech } from "@/lib/speech";
import { CHAT_LIMITS, type ChatAnswer, type ChatContext, type ChatTurn } from "@/lib/chat";

interface Props {
  /** The page's own numbers, built by the page. Null while there is nothing to ask about. */
  context: ChatContext | null;
  me: boolean;
  name: string;
}

interface Exchange {
  question: string;
  answer?: string;
  problem?: string;
}

// Asked once per visit: is the assistant set up on this deployment?
let enabledOnce: Promise<boolean> | null = null;
const isEnabled = () =>
  (enabledOnce ??= fetch("/api/chat", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { enabled: false }))
    .then((d: { enabled?: boolean }) => d.enabled === true)
    .catch(() => false));

/** Whether the assistant is set up here. False until the answer is known. */
export function useAskEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    isEnabled().then((on) => alive && setEnabled(on));
    return () => {
      alive = false;
    };
  }, []);
  return enabled;
}

/**
 * A small box for asking about the day in words. The answer is written by an AI model that is
 * given this page's numbers and told to explain them and nothing else. It never changes a state
 * or a score. The box is hidden when the assistant is not set up.
 */
export default function AskBox({ context, me, name }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<Exchange[]>([]);
  const [model, setModel] = useState<string | null>(null);
  const speech = useSpeech((said) => setText((t) => (t ? `${t} ${said}` : said).slice(0, CHAT_LIMITS.question)));
  useEffect(() => {
    let alive = true;
    isEnabled().then((on) => alive && setEnabled(on));
    return () => {
      alive = false;
    };
  }, []);

  if (!enabled || !context) return null;

  const whose = me ? "my" : `${name}'s`;
  const ideas = [
    me ? "When should I do my hardest work today?" : `When is ${name} likely to be most tired today?`,
    me ? "Why am I in this state right now?" : `Why is ${name} in this state right now?`,
    context.events?.length ? "Which of the upcoming events should be moved?" : "What does predicted sleepiness mean?",
  ];

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setText("");
    const history: ChatTurn[] = log
      .filter((x) => x.answer)
      .slice(-3)
      .flatMap((x) => [
        { role: "user" as const, content: x.question },
        { role: "assistant" as const, content: x.answer! },
      ]);
    setLog((l) => [...l, { question: q }]);
    const finish = (patch: Partial<Exchange>) => setLog((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, ...patch } : x)));
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, context, history }),
      });
      const data = (await res.json().catch(() => null)) as (Partial<ChatAnswer> & { message?: string }) | null;
      if (!res.ok || !data?.answer) finish({ problem: data?.message ?? "The assistant could not answer just now." });
      else {
        finish({ answer: data.answer });
        setModel(data.model ?? null);
      }
    } catch {
      finish({ problem: "The assistant could not be reached. The page's own numbers are unaffected." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel ask" id="ask" aria-label={`Ask about ${whose} day`}>
      <div className="panel-head">
        <div>
          <h2>Ask about {whose} day</h2>
          <p className="sub">
            An AI assistant that explains the numbers on this page in plain words. It does not decide any state or score, and it is not medical advice.
          </p>
        </div>
      </div>

      {log.length > 0 && (
        <ol className="ask-log" aria-live="polite">
          {log.map((x, i) => (
            <li key={i}>
              <p className="ask-q">{x.question}</p>
              {x.answer ? <p className="ask-a">{x.answer}</p> : x.problem ? <p className="form-error">{x.problem}</p> : <p className="ask-a ask-wait">Thinking…</p>}
            </li>
          ))}
        </ol>
      )}

      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <input
          className="input"
          type="text"
          value={text}
          maxLength={CHAT_LIMITS.question}
          placeholder={me ? "For example: when should I take a break?" : `For example: when should ${name} take a break?`}
          aria-label="Your question"
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
        />
        {speech.supported && (
          <button type="button" className={speech.listening ? "btn mic-btn is-on" : "btn mic-btn"} onClick={speech.toggle} disabled={busy} aria-label={speech.listening ? "Stop listening" : "Speak your question"}>
            {micLabel(speech.listening)}
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
          {busy ? "Asking…" : "Ask"}
        </button>
      </form>
      {log.length === 0 && (
        <div className="ask-ideas">
          {ideas.map((q) => (
            <button key={q} type="button" className="btn btn-small" disabled={busy} onClick={() => void ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      <p className="footnote">
        Sent to Groq when you ask: your question, the states and predicted sleepiness for the day shown, the summary sentences above, usual sleep times
        {context.events?.length ? ", and the titles and times of upcoming calendar events" : ""}. Not sent: names, emails, heart rate or HRV numbers, or a
        calendar address. Nothing is stored by this site. The answer is written by an AI model{model ? ` (${model})` : ""} and can be wrong: the numbers on
        the page are the record.
      </p>
    </section>
  );
}
