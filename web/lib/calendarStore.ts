"use client";

import { useSyncExternalStore } from "react";
import { AUTH_ENABLED } from "./config";
import { parseIcs, type IcsEvent } from "./ics";

// The calendar shown on the day strip. It comes from one of two places:
//   a file    read in this tab and never uploaded; gone when the tab closes.
//   a link    a calendar address (.ics subscription). The server fetches it and sends back
//             the events. Signed in, the address is saved to the account. Signed out, it is
//             kept in this browser and sent again on the next visit. It is a secret, so it
//             is never put in a page address and never shown again after it is linked.
interface CalendarState {
  events: IcsEvent[];
  fileName: string;
  source: "file" | "link";
}

export interface CalendarLinkState {
  /** Host of the linked calendar, for display. Null when nothing is linked. */
  host: string | null;
  kept: "account" | "browser" | null;
  busy: boolean;
  problem: string | null;
}

const BROWSER_KEY = "fm_calendar_link";
const NO_LINK: CalendarLinkState = { host: null, kept: null, busy: false, problem: null };

let state: CalendarState | null = null;
let link: CalendarLinkState = NO_LINK;
let linked: CalendarState | null = null;
let restored = false;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  if (!restored) {
    restored = true;
    void restoreLinkedCalendar();
  }
  return () => listeners.delete(l);
};

function setLink(patch: Partial<CalendarLinkState>) {
  link = { ...link, ...patch };
  emit();
}

const stored = (): string | null => {
  try {
    return window.localStorage.getItem(BROWSER_KEY);
  } catch {
    return null;
  }
};
const store = (address: string | null) => {
  try {
    if (address) window.localStorage.setItem(BROWSER_KEY, address);
    else window.localStorage.removeItem(BROWSER_KEY);
  } catch {
    // Private windows can refuse storage; the link then lasts for this visit only.
  }
};

interface Answer {
  linked?: boolean;
  host?: string;
  kept?: "account" | "browser";
  events?: IcsEvent[];
  problem?: string;
  message?: string;
}

async function ask(method: "GET" | "POST" | "DELETE", address?: string): Promise<{ ok: boolean; status: number; body: Answer }> {
  const res = await fetch("/api/calendar", {
    method,
    cache: "no-store",
    headers: address ? { "Content-Type": "application/json" } : undefined,
    body: address ? JSON.stringify({ url: address }) : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as Answer;
  return { ok: res.ok, status: res.status, body };
}

function applyLinked(body: Answer) {
  linked = { events: body.events ?? [], fileName: `Linked calendar (${body.host ?? "calendar"})`, source: "link" };
  if (!state || state.source === "link") state = linked;
  link = { host: body.host ?? null, kept: body.kept ?? "browser", busy: false, problem: body.problem ?? null };
  emit();
}

/** Links a calendar by its address. Throws with a message a person can read. */
export async function linkCalendar(address: string): Promise<number> {
  setLink({ busy: true, problem: null });
  try {
    const { ok, body } = await ask("POST", address.trim());
    if (!ok || !body.linked) throw new Error(body.message ?? "That calendar could not be linked. Try again in a moment.");
    store(body.kept === "account" ? null : address.trim());
    if (state?.source === "file") state = null;
    applyLinked(body);
    return (body.events ?? []).length;
  } catch (e) {
    setLink({ busy: false });
    throw e instanceof Error ? e : new Error("That calendar could not be linked.");
  }
}

/** Fetches the linked calendar again: from the account when signed in, else from the address kept in this browser. */
export async function restoreLinkedCalendar(): Promise<void> {
  if (typeof window === "undefined") return;
  setLink({ busy: true });
  try {
    if (AUTH_ENABLED) {
      const account = await ask("GET").catch(() => null);
      if (account?.ok && account.body.linked) return applyLinked(account.body);
    }
    const address = stored();
    if (!address) return setLink({ busy: false });
    const { ok, status, body } = await ask("POST", address);
    if (ok && body.linked) {
      // Signing in after linking moves the address from this browser to the account.
      if (body.kept === "account") store(null);
      return applyLinked(body);
    }
    // The address stays in this browser unless the calendar itself turned it down.
    const host = hostOf(address);
    link = { host, kept: "browser", busy: false, problem: body.message ?? (status >= 500 ? "The linked calendar could not be refreshed just now." : "The linked calendar could not be read.") };
    emit();
  } catch {
    setLink({ busy: false, problem: stored() ? "The linked calendar could not be refreshed just now." : null });
  }
}

const hostOf = (address: string): string | null => {
  try {
    return new URL(address.replace(/^webcals?:\/\//i, "https://")).hostname;
  } catch {
    return null;
  }
};

/** Forgets the linked calendar, in the account and in this browser. */
export async function unlinkCalendar(): Promise<void> {
  store(null);
  linked = null;
  if (state?.source === "link") state = null;
  link = NO_LINK;
  emit();
  if (AUTH_ENABLED) await ask("DELETE").catch(() => null);
}

export function setCalendarFromText(text: string, fileName: string): number {
  const events = parseIcs(text);
  if (events.length === 0) throw new Error("No events were found in that file. Export the calendar as an .ics file and try again.");
  state = { events, fileName, source: "file" };
  emit();
  return events.length;
}

/** Removes a chosen file. A linked calendar, if there is one, shows again. */
export function clearCalendar() {
  state = linked;
  emit();
}

export function useCalendar(): CalendarState | null {
  return useSyncExternalStore(subscribe, () => state, () => null);
}

export function useCalendarLink(): CalendarLinkState {
  return useSyncExternalStore(subscribe, () => link, () => NO_LINK);
}
