import type { MapData, Person, StateDef, StateKey, TimelineRow } from "./types";
import { hourOf } from "./time";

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
