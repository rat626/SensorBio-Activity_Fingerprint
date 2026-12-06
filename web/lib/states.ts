import type { MapData, Person, StateDef, StateKey, TimelineRow } from "./types";
import { dayOf, hourOf } from "./time";
import type { Timeline } from "./types";

export const ASLEEP: StateDef = { key: "asleep", label: "Asleep", color: "#aab1bd" };
export const UNKNOWN: StateDef = { key: "unknown", label: "No data", color: "#e3e5ea" };

export function stateDef(map: MapData, key: StateKey | null | undefined): StateDef {
  if (!key) return UNKNOWN;
  if (key === "asleep") return ASLEEP;
  return map.states.find((s) => s.key === key) ?? { key, label: key.charAt(0).toUpperCase() + key.slice(1), color: "#8a8f98" };
}

/** Usual state for each hour of the day: from people.json when present, otherwise the most common state in the timeline. */
export function usualStates(person: Person | undefined, rows: TimelineRow[]): (StateKey | null)[] {
  if (person?.usual_states && person.usual_states.length === 24) return person.usual_states;
  const counts: Record<string, number>[] = Array.from({ length: 24 }, () => ({}));
  for (const r of rows) {
    const c = counts[hourOf(r.t)];
    if (c) c[r.state] = (c[r.state] ?? 0) + 1;
  }
  return counts.map((c) => {
    const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : null;
  });
}

/**
 * Picks the day and person Replay should open on: a workout followed by Fatigued hours,
 * on a day with good coverage. Falls back to the fullest day when nobody has a workout.
 */
export function pickReplayStory(timeline: Timeline): { day: string; alias: string | null } | null {
  let best: { day: string; alias: string | null; score: number } | null = null;
  const coverage: Record<string, number> = {};
  const perPersonDay: Record<string, TimelineRow[]> = {};
  for (const [alias, rows] of Object.entries(timeline)) {
    for (const r of rows) {
      const d = dayOf(r.t);
      coverage[d] = (coverage[d] ?? 0) + 1;
      (perPersonDay[`${d}|${alias}`] ??= []).push(r);
    }
  }
  for (const [key, rows] of Object.entries(perPersonDay)) {
    const [day, alias] = key.split("|");
    const firstWorkout = rows.findIndex((r) => r.workout);
    if (firstWorkout < 0) continue;
    const after = rows.slice(firstWorkout + 1);
    const fatiguedAfter = after.filter((r) => r.state === "fatigued").length;
    const recoveringAfter = after.filter((r) => r.state === "recovering").length;
    const score = fatiguedAfter * 3 + Math.min(recoveringAfter, 3) * 2 + rows.length / 24 + (fatiguedAfter && recoveringAfter ? 5 : 0);
    if (!best || score > best.score) best = { day, alias, score };
  }
  if (best) return { day: best.day, alias: best.alias };
  const fullest = Object.entries(coverage).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
  return fullest ? { day: fullest[0], alias: null } : null;
}

/** Name to show for an alias: people.json first, then the label sent with a live reading. */
export function personLabel(people: Person[], alias: string, fallback?: string): string {
  return people.find((p) => p.alias === alias)?.label ?? fallback ?? (alias.length <= 2 ? `Participant ${alias}` : alias);
}

/** One or two characters for the dot. Longer aliases, such as "Live", use their first letter. */
export const dotText = (alias: string) => (alias.length <= 2 ? alias : alias.charAt(0).toUpperCase());
