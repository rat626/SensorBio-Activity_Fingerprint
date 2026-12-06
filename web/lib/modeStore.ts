"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api, refreshAccount, useAccount } from "./account";
import { DEFAULT_MODE, parseMode, type Mode } from "./mode";

// The mode a person chose (lib/mode.ts). Signed in, it is saved to the account so it follows
// them to another browser. Signed out, it stays in this browser. "Decide later" hides the
// first-visit question for this browser tab only.

const BROWSER_KEY = "fm_mode";
const LATER_KEY = "fm_mode_later";

let browserMode: Mode | null = null;
let later = false;
let read = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readBrowser() {
  if (read) return;
  read = true;
  try {
    browserMode = parseMode(window.localStorage.getItem(BROWSER_KEY));
    later = window.sessionStorage.getItem(LATER_KEY) === "1";
  } catch {
    browserMode = null;
  }
}

function writeBrowser(mode: Mode | null) {
  browserMode = mode;
  try {
    if (mode === null) window.localStorage.removeItem(BROWSER_KEY);
    else window.localStorage.setItem(BROWSER_KEY, mode);
  } catch {
    // Private windows can refuse storage; the choice then lasts for this visit only.
  }
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export interface ModeState {
  /** The mode in use. "both" until the person chooses. */
  mode: Mode;
  /** What the person chose, or null when they have not been asked or have not answered. */
  chosen: Mode | null;
  /** True when the first-visit question should be shown. */
  ask: boolean;
  /** False until the browser and the account have been read. */
  ready: boolean;
  save: (mode: Mode) => Promise<void>;
  /** Hide the question for this visit without choosing. */
  decideLater: () => void;
}

export function useMode(): ModeState {
  const { account } = useAccount();
  const inBrowser = useSyncExternalStore(
    subscribe,
    () => (readBrowser(), browserMode),
    () => null,
  );
  const putOff = useSyncExternalStore(
    subscribe,
    () => (readBrowser(), later),
    () => false,
  );
  const signedIn = !!account?.signedIn;
  const inAccount = signedIn ? parseMode(account?.mode) : null;

  // A choice made before signing in moves to the account once.
  useEffect(() => {
    if (!signedIn || inAccount !== null || inBrowser === null) return;
    api("/api/me/mode", { method: "PUT", body: { mode: inBrowser } }).then(
      () => refreshAccount(),
      () => undefined,
    );
  }, [signedIn, inAccount, inBrowser]);

  const save = async (mode: Mode) => {
    // The browser copy is kept as well, so the page does not flicker back to "both" while
    // the account is being read on the next visit.
    writeBrowser(mode);
    if (signedIn) {
      await api("/api/me/mode", { method: "PUT", body: { mode } });
      refreshAccount();
    }
  };
  const decideLater = () => {
    later = true;
    try {
      window.sessionStorage.setItem(LATER_KEY, "1");
    } catch {
      /* lasts until the page is reloaded */
    }
    emit();
  };

  const chosen = inAccount ?? inBrowser;
  const ready = !!account;
  return { mode: chosen ?? DEFAULT_MODE, chosen, ask: ready && chosen === null && !putOff, ready, save, decideLater };
}
