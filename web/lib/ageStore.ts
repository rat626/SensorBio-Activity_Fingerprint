"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api, refreshAccount, useAccount } from "./account";
import { parseAge } from "./age";

// The age a person typed, used only for the heart-rate line of the Active rule (lib/age.ts).
// Signed in, it is saved to the account, so a linked band's own hours are worked out with it
// on the server. Signed out, it stays in this browser. It is never put in a page address.

const BROWSER_KEY = "fm_age";

let browserAge: number | null = null;
let read = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readBrowser() {
  if (read) return;
  read = true;
  try {
    browserAge = parseAge(window.localStorage.getItem(BROWSER_KEY));
  } catch {
    browserAge = null;
  }
}

function writeBrowser(age: number | null) {
  browserAge = age;
  try {
    if (age === null) window.localStorage.removeItem(BROWSER_KEY);
    else window.localStorage.setItem(BROWSER_KEY, String(age));
  } catch {
    // Private windows can refuse storage; the age then lasts for this visit only.
  }
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export interface AgeState {
  /** The age in use, or null when none was given (25 is then assumed). */
  age: number | null;
  /** Where it is kept. */
  kept: "account" | "browser" | null;
  /** False until the browser and the account have been read. */
  ready: boolean;
  save: (age: number | null) => Promise<void>;
}

export function useAge(): AgeState {
  const { account } = useAccount();
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => (readBrowser(), browserAge),
    () => null,
  );
  const signedIn = !!account?.signedIn;
  const inAccount = signedIn ? parseAge(account?.age) : null;

  // An age typed before signing in moves to the account once, so the server can use it.
  useEffect(() => {
    if (!signedIn || inAccount !== null || inBrowser === null) return;
    api("/api/me/age", { method: "PUT", body: { age: inBrowser } }).then(
      () => {
        writeBrowser(null);
        refreshAccount();
      },
      () => undefined,
    );
  }, [signedIn, inAccount, inBrowser]);

  const save = async (age: number | null) => {
    if (signedIn) {
      await api("/api/me/age", { method: "PUT", body: { age } });
      writeBrowser(null);
      refreshAccount();
    } else {
      writeBrowser(age);
    }
  };

  const age = inAccount ?? inBrowser;
  return { age, kept: age === null ? null : inAccount !== null ? "account" : "browser", ready: !!account, save };
}
