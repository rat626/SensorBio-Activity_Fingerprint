"use client";

import { useCallback, useEffect, useState } from "react";
import { AUTH_ENABLED } from "./config";

export interface TeamSummary {
  key: string;
  name: string;
  role: "owner" | "member";
  owner: string;
  people: number;
  /** Sample participants added to the team for a demo. */
  samples?: number;
}

export interface Account {
  /** False when sign-in is not set up on this deployment. */
  auth: boolean;
  signedIn: boolean;
  name?: string;
  link?: { method: "oauth" | "email"; linked_at: string } | null;
  /** The age this person saved to their account, or null. */
  age?: number | null;
  /** How this person chose to use the site (lib/mode.ts), or null when they have not chosen. */
  mode?: "personal" | "team" | "both" | null;
  /** Ids of flagged Body signals events this person dismissed (lib/dismiss.ts). */
  dismissed?: string[];
  /** This person's self-ratings of sleepiness (lib/rating.ts). */
  ratings?: unknown[];
  /** Names this person gave to members of teams they own (lib/nicknames.ts). Only they see them. */
  nicknames?: Record<string, string>;
  can: { oauth: boolean; email: boolean };
  teams?: TeamSummary[];
  invites?: TeamSummary[];
}

const OFF: Account = { auth: false, signedIn: false, can: { oauth: false, email: false } };

let cached: Promise<Account> | null = null;
const listeners = new Set<() => void>();

function load(): Promise<Account> {
  if (!AUTH_ENABLED) return Promise.resolve(OFF);
  if (!cached) {
    cached = fetch("/api/account", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Account>) : OFF))
      .catch(() => OFF);
  }
  return cached;
}

/** Forget the cached answer and tell every screen that shows it to ask again. */
export function refreshAccount() {
  cached = null;
  listeners.forEach((fn) => fn());
}

export function useAccount(): { account: Account | null; reload: () => void } {
  const [account, setAccount] = useState<Account | null>(AUTH_ENABLED ? null : OFF);
  const [n, setN] = useState(0);
  useEffect(() => {
    const bump = () => setN((x) => x + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    load().then((a) => alive && setAccount(a));
    return () => {
      alive = false;
    };
  }, [n]);
  const reload = useCallback(() => refreshAccount(), []);
  return { account, reload };
}

/** Calls one of the site's own API routes and returns its JSON, or throws its message. */
export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    cache: "no-store",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok) throw new Error(data?.message ?? `The request failed (${res.status}).`);
  return data as T;
}
