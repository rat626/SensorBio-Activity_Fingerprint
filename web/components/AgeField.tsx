"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AGE_MAX, AGE_MIN, ASSUMED_AGE, LINE_PER_YEAR, STUDY_MAX_AGE, parseAge } from "@/lib/age";
import { useAge } from "@/lib/ageStore";

interface Props {
  /** What the age did on this page, in a sentence. Shown once an age is set. */
  effect?: ReactNode;
}

/**
 * Lets a person give their age, and says exactly what it changes: the heart-rate line of the
 * Active rule, and nothing else.
 */
export default function AgeField({ effect }: Props) {
  const { age, kept, ready, save } = useAge();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => setText(age === null ? "" : String(age)), [age]);

  const submit = async (next: number | null) => {
    setBusy(true);
    setProblem(null);
    try {
      await save(next);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The age could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  const typed = parseAge(text);
  const perDecade = Math.round(LINE_PER_YEAR * 10);

  return (
    <section className="age-bar" id="age" aria-label="Your age">
      <form
        className="age-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (typed === null) setProblem(`Enter a whole number of years from ${AGE_MIN} to ${AGE_MAX}.`);
          else void submit(typed);
        }}
      >
        <label htmlFor="age-input">Your age</label>
        <input
          id="age-input"
          className="input age-input"
          type="number"
          inputMode="numeric"
          min={AGE_MIN}
          max={AGE_MAX}
          step={1}
          placeholder={String(ASSUMED_AGE)}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={!ready || busy}
        />
        <button type="submit" className="btn btn-primary btn-small" disabled={!ready || busy || text.trim() === "" || typed === age}>
          {busy ? "Saving…" : "Save"}
        </button>
        {age !== null && (
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void submit(null)}>
            Clear
          </button>
        )}
      </form>
      <div className="age-text">
        <p>
          {age === null ? (
            <>
              No age given, so {ASSUMED_AGE} is assumed. Age changes one rule: the heart rate at which an hour counts as <strong>Active</strong> without
              steps.
            </>
          ) : (
            <>
              Age {age} is in use, {kept === "account" ? "saved to your account where only you can read it" : "kept in this browser only"}. It changes one
              rule: the heart rate at which an hour counts as <strong>Active</strong> without steps.
            </>
          )}{" "}
          {age !== null && effect}
        </p>
        {problem && <p className="form-error">{problem}</p>}
        {age !== null && age > STUDY_MAX_AGE && (
          <p className="age-caution">The formula behind this was measured on healthy adults aged 18 to {STUDY_MAX_AGE}, so past that age it is an extension.</p>
        )}
        <details className="howto age-detail">
          <summary>What age changes, and what it does not</summary>
          <ul>
            <li>
              <strong>Changes:</strong> an hour is Active without steps when its average heart rate reaches 40% of the way from resting to maximum heart rate
              (ACSM position stand, Garber 2011). Maximum heart rate is taken as 208 − 0.7 × age (Tanaka 2001, healthy adults aged 18 to {STUDY_MAX_AGE}). So
              each ten years of age lowers that line by about {perDecade} bpm. A few hours near the line can move between Active and another state; most hours
              do not change.
            </li>
            <li>
              <strong>Does not change:</strong> predicted sleepiness, the strain test on HRV and heart rate, time awake, missed sleep and the body clock. None
              of the published rules behind them takes age, and no age adjustment has been added without a source.
            </li>
            <li>
              <strong>Where it applies:</strong> your own hours from a linked band, and the sample person on this page as a what-if. Other people&apos;s pages
              and the sample team keep the assumed age of {ASSUMED_AGE}.
            </li>
            <li>
              <strong>Limits:</strong> the formula gives the average maximum for an age. Its authors note it may not precisely predict one person&apos;s
              true maximum, so treat the line as an estimate.
            </li>
          </ul>
        </details>
      </div>
    </section>
  );
}
