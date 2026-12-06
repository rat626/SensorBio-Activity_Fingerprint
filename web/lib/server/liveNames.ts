// LIVE_NAMES: optional server setting, a JSON object from a Sensor Bio account email to the name
// to show for that band's live row, for wearers who agreed to be shown by name, e.g.
//   {"person@example.com": "First name"}
// Only the name is ever sent to the browser. The emails and names live only in the server
// setting: never in git, tests, logs or the answer.

export function parseLiveNames(raw: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw || !raw.trim()) return out;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [email, name] of Object.entries(v as Record<string, unknown>)) {
    if (typeof name !== "string") continue;
    const clean = name.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    const key = email.trim().toLowerCase();
    if (clean && key.includes("@")) out.set(key, clean);
  }
  return out;
}

/** User id to display name, for the users whose email is in the map. */
export function namesById(users: { id: string; email?: string }[], names: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const u of users) {
    const name = u.email ? names.get(u.email.trim().toLowerCase()) : undefined;
    if (name) out.set(u.id, name);
  }
  return out;
}
