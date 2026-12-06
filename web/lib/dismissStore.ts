"use client";

import { useSyncExternalStore } from "react";
import { api, useAccount } from "./account";
import { dismissId, parseDismissed, withDismissal } from "./dismiss";

// Which flagged events this person has dismissed (lib/dismiss.ts). Signed in, the list is in
// the account, so it follows them to another browser. Signed out, it stays in this browser.

const BROWSER_KEY = "fm_dismissed";
const NONE: string[] = [];

let browser: string[] = NONE;
let read = false;
/** The account's list as last answered by the server in this visit, once a change was made. */
let fromServer: string[] | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readBrowser() {
  if (read) return;
  read = true;
  try {
    browser = parseDismissed(JSON.parse(window.localStorage.getItem(BROWSER_KEY) ?? "[]"));
  } catch {
    browser = NONE;
  }
}

function writeBrowser(list: string[]) {
  browser = list;
  try {
    if (list.length === 0) window.localStorage.removeItem(BROWSER_KEY);
    else window.localStorage.setItem(BROWSER_KEY, JSON.stringify(list));
  } catch {
    // Private windows can refuse storage; the choice then lasts for this visit only.
  }
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export interface Dismissals {
  /** True when this person dismissed that event on that person's card. */
  has: (who: string, key: string) => boolean;
  /** Dismiss (true) or undo (false). */
  set: (who: string, key: string, on: boolean) => void;
}

export function useDismissals(): Dismissals {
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
  const list = signedIn ? (server ?? parseDismissed(account?.dismissed)) : inBrowser;

  return {
    has: (who, key) => {
      const id = dismissId(who, key);
      return !!id && list.includes(id);
    },
    set: (who, key, on) => {
      const id = dismissId(who, key);
      if (!id) return;
      if (!signedIn) {
        writeBrowser(withDismissal(inBrowser, id, on));
        return;
      }
      // Show the change at once, then let the server's answer stand.
      fromServer = withDismissal(list, id, on);
      emit();
      api<{ dismissed: string[] }>("/api/me/dismissed", { method: "PUT", body: { id, dismissed: on } }).then(
        (r) => {
          fromServer = parseDismissed(r.dismissed);
          emit();
        },
        () => undefined, // Not saved: the change still shows for this visit.
      );
    },
  };
}
