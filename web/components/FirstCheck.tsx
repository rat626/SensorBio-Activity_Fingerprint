"use client";

import { useSignals, type OnsetCheck } from "@/lib/signals";

/**
 * Where the misses are, worked out from the engine's own counts (nothing is assumed): the people
 * whose recorded sleep usually came more than the window after the predicted time, that is, who
 * stayed awake well past it. Says nothing when the counts do not show such a group. Pure, so it can be tested.
 */
export function missLine(check: Pick<OnsetCheck, "nights" | "by_person" | "window_hours">): string | null {
  const people = Object.values(check.by_person ?? {});
  const missedAll = check.nights ? check.nights.periods - check.nights.close : people.reduce((n, p) => n + p.periods - p.close, 0);
  const late = people.filter((p) => p.periods > p.close && p.median_gap_hours != null && p.median_gap_hours > check.window_hours);
  const missedLate = late.reduce((n, p) => n + p.periods - p.close, 0);
  if (missedAll <= 0 || late.length === 0 || missedLate * 2 < missedAll) return null;
  const gaps = late.map((p) => p.median_gap_hours as number).sort((a, b) => a - b);
  const range = gaps[0] === gaps[gaps.length - 1] ? `${gaps[0]}` : `${gaps[0]} to ${gaps[gaps.length - 1]}`;
  const who = late.length === 1 ? "one person who" : `${late.length} people who`;
  return `${missedLate} of the ${missedAll} nights it missed belong to ${who} usually stayed awake ${range} hours past the predicted time (their median). Staying awake past that time is what the team board is there to point out.`;
}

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
  const misses = missLine(check);
  return (
    <div className="first-check">
      <p>
        <span className="first-check-tag">First check</span>
        {check.sentence} {check.comparison}
      </p>
      {misses && <p>{misses}</p>}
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
