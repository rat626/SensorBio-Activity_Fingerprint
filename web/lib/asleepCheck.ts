// "Possibly asleep" for a live reading. The band reports a sleep only after it ends, so a
// live reading can still count as awake while the person sleeps. The engine writes the rule,
// its words and each person's numbers to signals.json (engine/README.md); nothing here
// changes them. It is used for live readings only: stored hours already carry recorded sleep.

import { hourOf } from "./time";
import type { NowPerson } from "./types";

export interface AsleepRange {
  /** Top of the person's own sleeping heart rate range, bpm. */
  hr_high: number;
  /** Clock hours (0 to 23) in which they are usually asleep. */
  usual_hours: number[];
}

export interface PossiblyAsleepSpec {
  label: string;
  rule: string;
  note: string;
  our_choices?: string[];
  group: AsleepRange;
  /** Per person. A missing or null entry means the group's numbers are used. */
  people?: Record<string, AsleepRange | null>;
}

type Reading = Pick<NowPerson, "alias" | "t" | "hr" | "steps">;

/** Whose sleeping range a reading is compared with: the person's own, or the sample group's when they have none. */
export function asleepBasis(alias: string, spec: PossiblyAsleepSpec | null | undefined): "own" | "group" {
  return spec?.people?.[alias] ? "own" : "group";
}

/** The label, note and basis to carry with a reading that meets the rule. */
export function asleepFlag(alias: string, spec: PossiblyAsleepSpec): { label: string; note: string; basis: "own" | "group" } {
  return { label: spec.label, note: spec.note, basis: asleepBasis(alias, spec) };
}

/**
 * True when the reading has 0 steps in the hour, a heart rate at or below the top of the
 * sleeping range, and a local clock hour in which the person is usually asleep. Every part
 * must be known: a reading with steps or heart rate missing is never called possibly asleep.
 */
export function possiblyAsleep(p: Reading, spec: PossiblyAsleepSpec | null | undefined): boolean {
  if (!spec?.group || !p.t || p.hr == null || p.steps == null) return false;
  const own = spec.people?.[p.alias] ?? spec.group;
  if (!Number.isFinite(own.hr_high) || !Array.isArray(own.usual_hours)) return false;
  return p.steps === 0 && p.hr <= own.hr_high && own.usual_hours.includes(hourOf(p.t));
}

/**
 * Marks live readings that meet the rule. The state becomes "asleep" so the reading is not
 * counted as Recovering or Fatigued or put on the tired-stretch list, and the label and note
 * (the engine's words) are carried along so every page can say "Possibly asleep".
 */
export function markPossiblyAsleep<T extends NowPerson>(people: T[], spec: PossiblyAsleepSpec | null | undefined): T[] {
  return people.map((p) => {
    if (p.measured_state) return p; // already marked
    // The live route applies the same rule on the server and says so; its word is taken as it is.
    const flag = p.possibly_asleep ?? (possiblyAsleep(p, spec) ? asleepFlag(p.alias, spec!) : null);
    return flag
      ? { ...p, measured_state: p.state, state: "asleep" as const, node: null, pending_state: undefined, moved_from: undefined, moved_at: undefined, possibly_asleep: flag }
      : p;
  });
}
