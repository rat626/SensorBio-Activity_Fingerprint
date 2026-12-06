"use client";

import { useSyncExternalStore } from "react";
import { api, useAccount } from "./account";
import { parseRating, parseRatings, RATINGS_MAX, type Rating } from "./rating";

// Self-ratings of sleepiness (lib/rating.ts). Signed in, they are in the account, so they
// follow the person to another browser. Signed out, they stay in this browser.

const BROWSER_KEY = "fm_ratings";
const NONE: Rating[] = [];

let browser: Rating[] = NONE;
let read = false;
/** The account's list as last answered by the server in this visit, once a change was made. */
let fromServer: Rating[] | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readBrowser() {
  if (read) return;
  read = true;
  try {
    browser = parseRatings(JSON.parse(window.localStorage.getItem(BROWSER_KEY) ?? "[]"));
  } catch {
    browser = NONE;
  }
}

function writeBrowser(list: Rating[]) {
  browser = list;
  try {
    if (list.length === 0) window.localStorage.removeItem(BROWSER_KEY);
    else window.localStorage.setItem(BROWSER_KEY, JSON.stringify(list));
  } catch {
    // Private windows can refuse storage; the ratings then last for this visit only.
  }
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export interface Ratings {
  /** Every rating kept, oldest first. */
  all: Rating[];
  add: (rating: Rating) => void;
  /** Forget every rating given on one person's page. */
  clear: (who: string) => void;
}

export function useRatings(): Ratings {
  const { account } = useAccount();
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => (readBrowser(), browser),
    () => NONE,
  );
  const server = useSyncExternalStore(
    subscribe,
    () => fromServer,
    () => null,
  );
  const signedIn = !!account?.signedIn;
  const all = signedIn ? (server ?? parseRatings(account?.ratings)) : inBrowser;

  const settle = (next: Rating[], call: Promise<{ ratings: unknown }>) => {
    // Show the change at once, then let the server's answer stand.
    fromServer = next;
    emit();
    call.then(
      (r) => {
        fromServer = parseRatings(r.ratings);
        emit();
      },
      () => undefined, // Not saved: the change still shows for this visit.
    );
  };

  return {
    all,
    add: (rating) => {
      const clean = parseRating(rating);
      if (!clean) return;
      const next = [...all, clean].slice(-RATINGS_MAX);
      if (!signedIn) writeBrowser(next);
      else settle(next, api("/api/me/ratings", { method: "PUT", body: { rating: clean } }));
    },
    clear: (who) => {
      const next = all.filter((r) => r.who !== who);
      if (!signedIn) writeBrowser(next);
      else settle(next, api("/api/me/ratings", { method: "DELETE", body: { who } }));
    },
  };
}
