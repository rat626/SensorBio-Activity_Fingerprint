// One-tap dismissal of a "Worth checking" card (engine/README.md "Body signals").
//
// The engine gives every flagged event a stable key (flag_key, for example
// "rest_hr_high:2026-12-04:awake"). A person who knows the reason, such as "this was
// exercise", can dismiss that one event. What is remembered is only "whose card | which
// event": no reading, no reason typed by the person. A new event has a new key, so it flags again.
//
// Where it is kept: the signed-in person's private account record, or this browser when
// signed out. Never in an address, a log or the repository.

// Kept small: the account copy lives in private account metadata, which has a size limit.
export const DISMISS_MAX = 40;

const WHO = /^[A-Za-z0-9_-]{1,40}$/;
const KEY = /^[A-Za-z0-9_.:-]{1,80}$/;

/** "E" and "rest_hr_high:2026-12-04:awake" become "E|rest_hr_high:2026-12-04:awake", or null when either is not well formed. */
export function dismissId(who: string, key: string): string | null {
  return WHO.test(who) && KEY.test(key) ? `${who}|${key}` : null;
}

export function parseDismissId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const cut = v.indexOf("|");
  return cut > 0 ? dismissId(v.slice(0, cut), v.slice(cut + 1)) : null;
}

/** A stored list, cleaned: well-formed ids only, no repeats, the newest DISMISS_MAX kept. */
export function parseDismissed(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    const id = parseDismissId(item);
    if (id && !out.includes(id)) out.push(id);
  }
  return out.slice(-DISMISS_MAX);
}

/** The list with one id added (dismiss) or taken out (undo). */
export function withDismissal(list: string[], id: string, on: boolean): string[] {
  const rest = list.filter((x) => x !== id);
  return (on ? [...rest, id] : rest).slice(-DISMISS_MAX);
}
