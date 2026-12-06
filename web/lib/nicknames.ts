// Names a team's owner gives to members, for the owner's eyes only.
//
// A nickname is kept in the owner's private account record, never in the team, the public
// data files or the repository. The public sample pages keep "Participant A". Sample members
// are real hackathon participants shown under aliases, so the page suggests invented names.

/** Kept small: the list lives in private account metadata, which has a size limit. */
export const NICKNAMES_MAX = 40;
export const NICKNAME_LENGTH = 30;
/** How many sample participants one team can hold. */
export const SAMPLES_MAX = 12;

const ALIAS = /^[A-Za-z0-9_-]{1,12}$/;
const TEAM_ID = /^[a-f0-9]{12}$/;
const USER_ID = /^user_[A-Za-z0-9]{1,40}$/;

/** The last part of a team key (see teamKey in lib/server/account.ts). */
export const teamIdOf = (key: string): string | null => /-([a-f0-9]{12})$/.exec(key)?.[1] ?? null;

/** "s:A@0123456789ab" for sample participant A on that team, "u:user_x@..." for a real member. */
export function nicknameId(kind: "sample" | "member", who: string, teamId: string): string | null {
  if (!TEAM_ID.test(teamId)) return null;
  if (kind === "sample") return ALIAS.test(who) ? `s:${who}@${teamId}` : null;
  return USER_ID.test(who) ? `u:${who}@${teamId}` : null;
}

export function parseNicknameId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^([su]):([^@]+)@([a-f0-9]{12})$/.exec(v);
  return m ? nicknameId(m[1] === "s" ? "sample" : "member", m[2], m[3]) : null;
}

/** A typed name, tidied: one line, plain spaces, at most NICKNAME_LENGTH characters. Null when nothing is left. */
export function cleanNickname(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = v
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NICKNAME_LENGTH)
    .trim();
  return name.length > 0 ? name : null;
}

export type Nicknames = Record<string, string>;

/** A stored record, cleaned: well-formed ids and names only, at most NICKNAMES_MAX. */
export function parseNicknames(v: unknown): Nicknames {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Nicknames = {};
  for (const [k, name] of Object.entries(v as Record<string, unknown>)) {
    const id = parseNicknameId(k);
    const clean = cleanNickname(name);
    if (id && clean && Object.keys(out).length < NICKNAMES_MAX) out[id] = clean;
  }
  return out;
}

/** The sample aliases a team may hold: well formed, no repeats, at most SAMPLES_MAX. */
export function parseSamples(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const a of v) if (typeof a === "string" && ALIAS.test(a) && !out.includes(a)) out.push(a);
  return out.slice(0, SAMPLES_MAX);
}
