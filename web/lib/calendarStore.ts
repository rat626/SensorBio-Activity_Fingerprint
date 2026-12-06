"use client";

import { useSyncExternalStore } from "react";
import { parseIcs, type IcsEvent } from "./ics";

// The imported calendar lives only in this tab's memory. It is never uploaded or stored.
interface CalendarState {
  events: IcsEvent[];
  fileName: string;
}

let state: CalendarState | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setCalendarFromText(text: string, fileName: string): number {
  const events = parseIcs(text);
  if (events.length === 0) throw new Error("No events were found in that file. Export the calendar as an .ics file and try again.");
  state = { events, fileName };
  emit();
  return events.length;
}

export function clearCalendar() {
  state = null;
  emit();
}

export function useCalendar(): CalendarState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => null,
  );
}
