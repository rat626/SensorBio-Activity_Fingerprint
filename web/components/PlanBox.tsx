"use client";

import { useState } from "react";
import { micLabel, SPEECH_NOTE, useSpeech } from "@/lib/speech";
import { clockParts, PLAN_LIMITS, type PlanEvent } from "@/lib/plan";
import { minutesLabel } from "@/lib/time";

export interface CheckedPlan extends PlanEvent {
  /** "rough": a tired hour by the page's own check; "asleep": usually asleep then; "good": neither. */
  verdict: "rough" | "asleep" | "good";
}

interface Props {
  me: boolean;
  /** The page's own check of a span of clock minutes (same rule as calendar events). */
  check: (startMin: number, endMin: number) => CheckedPlan["verdict"];
  /** What a rough time means on this page, in a few words. */
  roughNote: string;
  onChange: (plan: CheckedPlan[]) => void;
}

const VERDICT_WORDS: Record<CheckedPlan["verdict"], string> = { rough: "Rough time", asleep: "Usually asleep", good: "Good time" };

/**
 * "Say or type a plan", after Tarun's Circadian Fingerprint project. The words go to /api/plan,
 * which only reads times out of them; each item is then checked here with the page's own rule.
 */
export default function PlanBox({ me, check, roughNote, onChange }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [plan, setPlan] = useState<CheckedPlan[] | null>(null);
  const [source, setSource] = useState<"model" | "parser" | null>(null);
  const speech = useSpeech((said) => setText((t) => (t ? `${t}, ${said}` : said).slice(0, PLAN_LIMITS.textChars)));

  const read = async () => {
    const clean = text.trim();
    if (!clean) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: clean.slice(0, PLAN_LIMITS.textChars) }) });
      const body = (await res.json().catch(() => null)) as { events?: { label: string; start_min: number; end_min: number; sleep?: boolean }[]; source?: "model" | "parser"; message?: string } | null;
      if (!res.ok || !body?.events) throw new Error(body?.message ?? "The plan could not be read just now.");
      const checked: CheckedPlan[] = body.events.map((e) => {
        const item = { label: e.label, startMin: e.start_min, endMin: e.end_min, ...(e.sleep ? { sleep: true } : {}) };
        // A bedtime is shown, not judged: being asleep then is the point.
        const verdict = item.sleep ? "good" : worst(clockParts(item).map(([a, b]) => check(a, b)));
        return { ...item, verdict };
      });
      setPlan(checked);
      setSource(body.source ?? null);
      onChange(checked);
      if (checked.length === 0) setProblem("No times found. Try something like: gym at 6, study 9 to 11, sleep by 1.");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The plan could not be read just now.");
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    setPlan(null);
    setSource(null);
    setProblem(null);
    onChange([]);
  };

  return (
    <div className="plan-box">
      <h3 className="cal-day">Say or type a plan</h3>
      <form
        className="plan-form"
        onSubmit={(e) => {
          e.preventDefault();
          void read();
        }}
      >
        <input
          type="text"
          value={text}
          maxLength={PLAN_LIMITS.textChars}
          onChange={(e) => setText(e.target.value)}
          placeholder="gym at 6, study 9 to 11, sleep by 1"
          aria-label={me ? "Your plan in plain words" : "A plan in plain words"}
        />
        {speech.supported && (
          <button type="button" className={speech.listening ? "btn mic-btn is-on" : "btn mic-btn"} onClick={speech.toggle} aria-label={speech.listening ? "Stop listening" : "Say the plan"}>
            {micLabel(speech.listening)}
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
          {busy ? "Reading…" : "Check plan"}
        </button>
      </form>
      {problem && <p className="note">{problem}</p>}
      {plan && plan.length > 0 && (
        <>
          <ul className="event-list plan-list">
            {plan.map((p, i) => (
              <li key={i} className={p.verdict === "rough" ? "is-flagged" : undefined}>
                <span className="event-time">
                  {minutesLabel(p.startMin % 1440)} to {minutesLabel(p.endMin % 1440)}
                </span>
                <span className="event-name">{p.label}</span>
                <span className={`event-verdict plan-${p.verdict}`}>{p.sleep ? "Bedtime" : VERDICT_WORDS[p.verdict]}</span>
              </li>
            ))}
          </ul>
          <p className="note">
            Rough time = {roughNote}. Usually asleep = {me ? "you are" : "this person is"} usually asleep then. The items also show on the Around the clock ring.{" "}
            <button type="button" className="link-button" onClick={clear}>
              Clear plan
            </button>
          </p>
        </>
      )}
      <details className="howto fineprint">
        <summary>How the plan is read</summary>
        <p>
          {source === "parser" ? "This plan was read by the site's own parser. " : ""}The words are sent to a language model (Groq) only to read out times and names; it
          decides nothing about tiredness, and the words are not stored. When it is off or fails, a small built-in parser reads them instead. Each item is then checked
          with the same rule as calendar events, at the usual value for that clock hour.{speech.supported ? ` ${SPEECH_NOTE}` : ""} After the plan view in Tarun&apos;s Circadian Fingerprint project.
        </p>
      </details>
    </div>
  );
}

function worst(v: CheckedPlan["verdict"][]): CheckedPlan["verdict"] {
  return v.includes("rough") ? "rough" : v.includes("asleep") ? "asleep" : "good";
}
