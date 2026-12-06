// How a person uses the site: for themselves, for a team, or both. The choice reshapes the
// sidebar, where "home" is, and which sections a page shows. It never changes a rule or a
// number. The iPhone app uses the same three values and the same words.

export type Mode = "personal" | "team" | "both";

export const DEFAULT_MODE: Mode = "both";

export interface ModeInfo {
  mode: Mode;
  label: string;
  /** One line, shown wherever the choice is offered. */
  text: string;
}

export const MODES: ModeInfo[] = [
  { mode: "personal", label: "Personal", text: "Just me. My states, my calendar and my questions. No team pages." },
  { mode: "team", label: "Team", text: "The people I look after. The team board, who is heading for a tired stretch, and invites." },
  { mode: "both", label: "Both", text: "Everything. My own map and my teams." },
];

export const MODE_QUESTION = "How do you want to use Fatigue Map?";
export const MODE_HINT = "You can change this at any time.";

export function parseMode(value: unknown): Mode | null {
  return value === "personal" || value === "team" || value === "both" ? value : null;
}

export const modeLabel = (mode: Mode) => MODES.find((m) => m.mode === mode)?.label ?? "Both";

/** Which part of the site a page belongs to. "shared" pages are shown in every mode. */
export type Section = "team" | "personal" | "shared";

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export function sectionOf(path: string): Section {
  if (under(path, "/team") || under(path, "/teams") || under(path, "/person") || under(path, "/join")) return "team";
  if (under(path, "/me")) return "personal";
  return "shared";
}

export function shows(mode: Mode, section: Section): boolean {
  return section === "shared" || mode === "both" || mode === section;
}

/** Where the logo and "home" lead in each mode. */
export function homeFor(mode: Mode): string {
  return mode === "personal" ? "/me" : mode === "team" ? "/team" : "/";
}

/** The first page of the app itself in each mode (the landing page is not one). */
export function startFor(mode: Mode): string {
  return mode === "personal" ? "/me" : "/team";
}
