"use client";

import { useEffect, useMemo, useState } from "react";
import { markPossiblyAsleep } from "./asleepCheck";
import { LIVE_ENABLED, LIVE_POLL_MS, LIVE_URL } from "./config";
import { useSignals } from "./signals";
import type { NowData, NowPerson } from "./types";

export type LiveStatus = "off" | "connecting" | "live" | "fallback";

export interface LiveState {
  status: LiveStatus;
  /** Snapshot people with the live reading merged in. */
  people: NowPerson[];
  /** The live entries on their own, with reading_age_minutes brought up to this minute. */
  live: NowPerson[];
}

/** Merges live entries over the snapshot. Pure, so it can be tested. */
export function mergeLive(snapshot: NowPerson[], live: NowPerson[]): NowPerson[] {
  const byAlias = new Map(live.map((p) => [p.alias, p]));
  const merged = snapshot.map((p) => {
    const l = byAlias.get(p.alias);
    if (!l) return { ...p, live: false };
    byAlias.delete(p.alias);
    return { ...p, ...l, hours_fatigued_today: l.hours_fatigued_today ?? p.hours_fatigued_today, live: true };
  });
  for (const l of byAlias.values()) merged.push({ ...l, hours_fatigued_today: l.hours_fatigued_today ?? 0, live: true });
  return merged;
}

/** Reads the people from an /api/now response. Entries count as live unless they say otherwise. */
export function parseLive(body: unknown): NowPerson[] {
  const people = (body as NowData | null)?.people;
  if (!Array.isArray(people)) throw new Error("The live response has no people list");
  return people.filter((p) => p && typeof p.alias === "string" && typeof p.state === "string" && p.live !== false);
}

/**
 * How many live readings in a row must agree before the Live dot moves.
 * This is our own engineering choice to stop the dot jumping on one odd reading
 * (for example one with HRV missing); it is not a published number.
 */
export const HOLD_READINGS = 2;

export interface Held {
  /** What the site shows: the newest numbers on the held circle and state. */
  shown: NowPerson;
  /** A different placement seen in the newest reading(s), not yet shown. */
  pending?: { node: string | null; state: string; count: number };
}

/**
 * Steadies the Live dot. The first reading is shown as it is. After that the dot keeps its
 * circle until HOLD_READINGS readings in a row agree on a different one: on the state when the
 * state changes, on the circle when only the circle changes. The numbers and the reading's age
 * always come from the newest reading. Pure, so it can be tested.
 */
export function holdPlacement(prev: Held | undefined, next: NowPerson, at = Date.now(), need = HOLD_READINGS): Held {
  if (!prev) return { shown: next };
  const { shown } = prev;
  const carry = { moved_from: shown.moved_from, moved_at: shown.moved_at };
  if (next.node === shown.node && next.state === shown.state) return { shown: { ...next, ...carry } };
  const stateChange = next.state !== shown.state;
  const agrees = prev.pending && prev.pending.state === next.state && (stateChange || prev.pending.node === next.node);
  const count = agrees ? prev.pending!.count + 1 : 1;
  if (count >= need) {
    return { shown: stateChange ? { ...next, moved_from: shown.state, moved_at: at } : { ...next, ...carry } };
  }
  return {
    shown: { ...next, ...carry, node: shown.node, state: shown.state, pending_state: stateChange ? next.state : undefined },
    pending: { node: next.node, state: next.state, count },
  };
}

// Kept outside the hook so the hold survives moving between pages.
const held = new Map<string, Held>();
const lastRaw = new Map<string, string>();

/** Runs every live entry through the hold. A reading identical to the last one is not counted twice. */
export function steady(people: NowPerson[], at = Date.now()): NowPerson[] {
  return people.map((p) => {
    const raw = JSON.stringify(p);
    const before = held.get(p.alias);
    if (before && lastRaw.get(p.alias) === raw) return before.shown;
    lastRaw.set(p.alias, raw);
    const after = holdPlacement(before, p, at);
    held.set(p.alias, after);
    return after.shown;
  });
}

export function ageLabel(minutes: number | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "age unknown";
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return "under a minute old";
  if (m < 60) return `${m} min old`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min old`;
}

/**
 * Asks the live route once a minute. While it answers, the band wearer's entry replaces the
 * snapshot entry, steadied by holdPlacement. After two failed tries in a row the snapshot is
 * shown again and status says so.
 */
export function useLive(snapshot: NowData | null): LiveState {
  const [reading, setReading] = useState<{ people: NowPerson[]; at: number } | null>(null);
  const [failures, setFailures] = useState(0);
  const [tried, setTried] = useState(false);
  const [tick, setTick] = useState(0);
  // The engine's "possibly asleep" rule, for live readings only (the band reports a sleep after it ends).
  const asleepSpec = useSignals()?.possibly_asleep;

  useEffect(() => {
    if (!LIVE_ENABLED) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch(LIVE_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`Live route answered ${res.status}`);
        const people = parseLive(await res.json());
        if (!alive) return;
        setReading({ people: steady(people), at: Date.now() });
        setFailures(0);
      } catch {
        if (alive) setFailures((f) => f + 1);
      } finally {
        if (alive) setTried(true);
      }
    };
    poll();
    const id = setInterval(poll, LIVE_POLL_MS);
    const clock = setInterval(() => setTick((t) => t + 1), 20_000);
    return () => {
      alive = false;
      clearInterval(id);
      clearInterval(clock);
    };
  }, []);

  return useMemo(() => {
    const base = snapshot?.people ?? [];
    const snapshotOnly = base.map((p) => ({ ...p, live: false }));
    if (!LIVE_ENABLED) return { status: "off" as const, people: snapshotOnly, live: [] };
    if (!tried) return { status: "connecting" as const, people: snapshotOnly, live: [] };
    if (!reading || failures >= 2 || reading.people.length === 0) return { status: "fallback" as const, people: snapshotOnly, live: [] };
    const waited = (Date.now() - reading.at) / 60_000;
    const live = markPossiblyAsleep(
      reading.people.map((p) => ({
        ...p,
        live: true,
        reading_age_minutes: p.reading_age_minutes != null ? p.reading_age_minutes + waited : undefined,
      })),
      asleepSpec,
    );
    return { status: "live" as const, people: mergeLive(base, live), live };
    // tick is listed so the age keeps counting between polls
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, reading, failures, tried, tick, asleepSpec]);
}
