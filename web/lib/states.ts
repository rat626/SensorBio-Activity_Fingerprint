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

/** The state to name for someone right now: the engine's "Possibly asleep" when a live reading meets its rule. */
export function nowLabel(map: MapData, p: { state: StateKey; possibly_asleep?: { label: string } }): string {
  return p.possibly_asleep?.label ?? stateDef(map, p.state).label;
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

const joinWords = (words: string[]) => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/**
 * One plain sentence about a person's pattern, from their own rows: the states that fill most
 * of their waking hours, and when Fatigued shows up.
 */
export function fingerprintSentence(name: string, rows: TimelineRow[], map: MapData, second = false): string {
  const awake = rows.filter((r) => r.state !== "asleep" && r.node);
  if (awake.length === 0) return `${name} ${second ? "have" : "has"} no waking readings yet.`;
  const counts = new Map<string, number>();
  for (const r of awake) counts.set(r.state, (counts.get(r.state) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked.filter(([, n], i) => i === 0 || (i === 1 && n / awake.length >= 0.15)).map(([k]) => stateDef(map, k).label);
  const share = Math.round((ranked.slice(0, top.length).reduce((sum, [, n]) => sum + n, 0) / awake.length) * 100);
  const fatigued = awake.filter((r) => r.state === "fatigued");
  let tail: string;
  if (fatigued.length === 0) tail = "No Fatigued hours have been recorded";
  else {
    // Hours after midnight count as the end of the evening before.
    const late = fatigued.map((r) => hourOf(r.t)).map((h) => (h < 5 ? h + 24 : h));
    const first = Math.min(...late);
    const h12 = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h % 24 < 12 ? "AM" : "PM"}`;
    const hours = `${fatigued.length} Fatigued ${fatigued.length === 1 ? "hour" : "hours"}`;
    tail = first >= 18 ? `${hours}, none before ${h12(first)}` : `${hours}, the earliest at ${h12(first)}`;
  }
  return `${name} ${second ? "spend" : "spends"} ${share}% of recorded waking hours in ${joinWords(top)}. ${tail}.`;
}
