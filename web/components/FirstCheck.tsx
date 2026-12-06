"use client";

import { useSignals } from "@/lib/signals";

interface Props {
  /** Sample person whose own count is added, when the engine has one for them. */
  alias?: string;
  /** How to name that person in the sentence, for example "you" or "Participant D". */
  who?: string;
}

/**
 * The engine's first check of predicted sleepiness against the sleep the band recorded
 * (signals.json "onset_check"). The sentences are the engine's own. It is a first check:
 * never called validation or accuracy, and the caveat is always one tap away.
 */
export default function FirstCheck({ alias, who }: Props) {
  const check = useSignals()?.onset_check;
  if (!check?.sentence) return null;
  const own = alias ? check.by_person?.[alias] : undefined;
  return (
    <div className="first-check">
      <p>
        <span className="first-check-tag">First check</span>
        {check.sentence} {check.comparison}
      </p>
      {own && own.periods > 0 && (
        <p>
          For {who ?? `Participant ${alias}`}: {own.close} of {own.periods} recorded nights within {check.window_hours} hours (the plain rule: {own.close_plain_rule} of{" "}
          {own.periods}).
        </p>
      )}
      <details>
        <summary>How this was checked</summary>
        <p>{check.method}</p>
        <p>{check.caveat}</p>
      </details>
    </div>
  );
}
