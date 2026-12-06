// Server-only client for the Sensor Bio REST API, used by /api/now.
// The key comes from the server environment and is never sent to the browser.
//
// Verified behaviour (Dec 5, real key):
// - /v1/biometrics is oldest-first after `last-timestamp` (ms). Rows arrive every
//   5-10 min, about 5 min behind real time. `bpm` is always set, `hrv` is often 0.
// - /v1/step/details?granularity=day gives hourly step buckets for a local date.
// - /v1/sleep can return several sessions for one date (main sleep and naps).
// - /v1/device-info gives the time of the band's last upload.

const API = "https://api.sensorbio.com";
/** Van Dongen et al. 2003: the nightly sleep need the missed-sleep sum is measured against. */
const SLEEP_NEED_HOURS = 8.16;

export type LiveReading = {
  /** ISO time of the newest heart-rate reading */
  t: string;
  hr: number | null;
  rmssd: number | null;
  /** steps over roughly the last 60 minutes */
  steps: number | null;
  hours_awake: number | null;
  /** Length of the last sleep (onset to wake), and hours awake with missed sleep counted: awake + max(0, 8.16 - sleep). */
  sleep_hours: number | null;
  effective_awake: number | null;
  /** local hour of day, 0-23.99 */
  hour: number;
  reading_age_minutes: number | null;
  rmssd_age_minutes: number | null;
  last_upload_age_minutes: number | null;
  tz_offset_mins: number;
};

export class LiveError extends Error {
  constructor(public code: string, message: string, public status = 502) {
    super(message);
  }
}

async function get<T>(key: string, path: string, params: Record<string, string | number>): Promise<{ status: number; json: T | null }> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const res = await fetch(`${API}${path}?${qs}`, {
    headers: { Authorization: `APIKey ${key}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401 || res.status === 403) throw new LiveError("unauthorized", "Sensor Bio rejected the API key", 502);
  if (res.status === 204) return { status: 204, json: null };
  const text = await res.text();
  let json: T | null = null;
  try {
    json = text ? (JSON.parse(text) as T) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

/** Whose data a request reads: one member through the organization key, or the owner of a user token. */
export type SbAuth = { kind: "org"; key: string; userId: string } | { kind: "bearer"; token: string };

/** GET for either kind of access. A user token reads only its owner, so it takes no user_id. */
export async function sbGet<T>(auth: SbAuth, path: string, params: Record<string, string | number>): Promise<{ status: number; json: T | null }> {
  const all = auth.kind === "org" ? { ...params, user_id: auth.userId } : params;
  const qs = new URLSearchParams(Object.entries(all).map(([k, v]) => [k, String(v)])).toString();
  const res = await fetch(`${API}${path}?${qs}`, {
    headers: { Authorization: auth.kind === "org" ? `APIKey ${auth.key}` : `Bearer ${auth.token}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 401 || res.status === 403) throw new LiveError("unauthorized", "Sensor Bio rejected the request", 502);
  if (res.status === 204) return { status: 204, json: null };
  const text = await res.text();
  let json: T | null = null;
  try {
    json = text ? (JSON.parse(text) as T) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

export type OrgUser = { id: string; name?: string; email?: string };
type Biometric = { timestamp: number; tz_offset_mins?: number; bpm?: number; hrv?: number };
type Device = { last_data_uploaded_at_ts?: number };
type SleepSession = { sleep_onset?: number; wakeup_time?: number; start_timestamp?: number; end_timestamp?: number };
type StepDetails = { metrics?: { type?: string; timeseries?: { time?: string; value?: number }[] }[] };

export const ms = (t: number) => (t && t < 1e11 ? t * 1000 : t);
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

export async function listUsers(key: string): Promise<OrgUser[]> {
  const users: OrgUser[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await get<{ users?: OrgUser[]; pagination?: Record<string, number> }>(key, "/v1/organizations/users", { page, items_per_page: 100 });
    if (r.status !== 200 || !r.json?.users?.length) break;
    users.push(...r.json.users);
    const pages = r.json.pagination?.available_pages ?? r.json.pagination?.availabe_pages ?? 1;
    if (page >= pages) break;
  }
  return users;
}

const userCache = new Map<string, { id: string; at: number }>();

/**
 * Resolve LIVE_PARTICIPANT to a Sensor Bio user id. Accepts a name as the
 * dashboard shows it, an email, or a user id. "auto" picks whoever uploaded
 * most recently and is meant for local testing only.
 */
export async function resolveParticipant(key: string, participant: string): Promise<string> {
  const want = norm(participant);
  const hit = userCache.get(want);
  if (hit && Date.now() - hit.at < (want === "auto" ? 30 : 60) * 60_000) return hit.id;

  const users = await listUsers(key);
  if (!users.length) throw new LiveError("no_users", "The organization returned no members");
  let id: string | undefined;
  if (want === "auto") {
    let best = 0;
    const queue = [...users];
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let u; (u = queue.shift()); ) {
          const r = await get<{ devices?: Device[] }>(key, "/v1/device-info", { user_id: u.id }).catch(() => null);
          const last = Math.max(0, ...(r?.json?.devices ?? []).map((d) => d.last_data_uploaded_at_ts ?? 0));
          if (last > best) {
            best = last;
            id = u.id;
          }
        }
      }),
    );
  } else {
    const exact = users.find((u) => [u.name, u.email, u.id].some((s) => norm(s) === want));
    const partial = exact ?? users.find((u) => norm(u.name).includes(want));
    id = partial?.id;
  }
  if (!id) throw new LiveError("participant_not_found", "LIVE_PARTICIPANT does not match any member of the organization", 404);
  userCache.set(want, { id, at: Date.now() });
  return id;
}

let uploadersCache: { at: number; key: string; ids: string[] } | null = null;

/**
 * Members whose band uploaded within the last `withinMin` minutes, newest first, at most `max`.
 * Used by LIVE_TEAM=auto to show more than one live row. Kept for 5 minutes per server instance.
 */
export async function recentUploaders(key: string, withinMin = 60, max = 8, now = Date.now()): Promise<string[]> {
  const cacheKey = `${withinMin}:${max}`;
  if (uploadersCache && uploadersCache.key === cacheKey && now - uploadersCache.at < 5 * 60_000) return uploadersCache.ids;
  const users = await listUsers(key);
  const found: { id: string; last: number }[] = [];
  const queue = [...users];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let u; (u = queue.shift()); ) {
        const r = await get<{ devices?: Device[] }>(key, "/v1/device-info", { user_id: u.id }).catch(() => null);
        const last = ms(Math.max(0, ...(r?.json?.devices ?? []).map((d) => d.last_data_uploaded_at_ts ?? 0)));
        if (last > 0 && now - last <= withinMin * 60_000) found.push({ id: u.id, last });
      }
    }),
  );
  const ids = found.sort((a, b) => b.last - a.last).slice(0, max).map((f) => f.id);
  uploadersCache = { at: now, key: cacheKey, ids };
  return ids;
}

async function recentBiometrics(key: string, user_id: string, sinceMs: number): Promise<Biometric[]> {
  const all: Biometric[] = [];
  let cursor = sinceMs;
  for (let page = 0; page < 6; page++) {
    const r = await get<{ data?: Biometric[] }>(key, "/v1/biometrics", { user_id, "last-timestamp": cursor, limit: 50 });
    const rows = r.json?.data ?? [];
    if (!rows.length) break;
    all.push(...rows);
    const last = Math.max(...rows.map((d) => ms(d.timestamp)));
    if (last <= cursor || rows.length < 50) break;
    cursor = last;
  }
  return all.map((d) => ({ ...d, timestamp: ms(d.timestamp) })).sort((a, b) => a.timestamp - b.timestamp);
}

const localDate = (t: number, offsetMins: number) => new Date(t + offsetMins * 60_000).toISOString().slice(0, 10);

export function isoWithOffset(t: number, offsetMins: number): string {
  const d = new Date(t + offsetMins * 60_000).toISOString().slice(0, 19);
  const sign = offsetMins < 0 ? "-" : "+";
  const a = Math.abs(offsetMins);
  return `${d}${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

/** Fetch the newest reading for one member, in the hourly table's units. */
export async function fetchLiveReading(key: string, user_id: string, now = Date.now()): Promise<LiveReading> {
  const DEFAULT_OFFSET = -360; // US Central standard time
  const [bio, dev] = await Promise.all([
    recentBiometrics(key, user_id, now - 90 * 60_000),
    get<{ devices?: Device[] }>(key, "/v1/device-info", { user_id }).catch(() => null),
  ]);
  const offset = bio.length ? bio[bio.length - 1].tz_offset_mins ?? DEFAULT_OFFSET : DEFAULT_OFFSET;

  const withHr = bio.filter((d) => (d.bpm ?? 0) > 0);
  const newestHr = withHr[withHr.length - 1];
  // average the heart rate over the 15 minutes up to the newest reading
  const hrWindow = newestHr ? withHr.filter((d) => d.timestamp >= newestHr.timestamp - 15 * 60_000) : [];
  const hr = hrWindow.length ? hrWindow.reduce((s, d) => s + (d.bpm ?? 0), 0) / hrWindow.length : null;
  const withHrv = bio.filter((d) => (d.hrv ?? 0) > 0);
  const newestHrv = withHrv[withHrv.length - 1];

  const today = localDate(now, offset);
  const [stepsRes, sleepToday] = await Promise.all([
    get<StepDetails>(key, "/v1/step/details", { user_id, date: today, granularity: "day" }).catch(() => null),
    get<{ data?: SleepSession[] }>(key, "/v1/sleep", { user_id, date: today }).catch(() => null),
  ]);

  // hourly buckets: `time` ends in Z but holds the local hour
  const localHour = new Date(now + offset * 60_000).getUTCHours();
  const series = stepsRes?.json?.metrics?.find((m) => m.type === "Steps")?.timeseries ?? [];
  const inHour = (h: number) => series.find((p) => p.time && new Date(p.time).getUTCHours() === h)?.value ?? 0;
  // Steps over roughly the last 60 minutes: this hour so far plus the unexpired
  // share of the previous hour, so the count does not drop to 0 on the hour.
  const minute = new Date(now + offset * 60_000).getUTCMinutes();
  const prev = localHour > 0 ? inHour(localHour - 1) * (1 - minute / 60) : 0;
  const steps = stepsRes?.status === 200 ? Math.round(inHour(localHour) + prev) : null;

  let sessions = sleepToday?.json?.data ?? [];
  if (!sessions.length) {
    const y = await get<{ data?: SleepSession[] }>(key, "/v1/sleep", { user_id, date: localDate(now - 86_400_000, offset) }).catch(() => null);
    sessions = y?.json?.data ?? [];
  }
  const wakes = sessions.map((s) => ms(s.wakeup_time ?? s.end_timestamp ?? 0)).filter((t) => t > 0 && t <= now);
  const lastWake = wakes.length ? Math.max(...wakes) : 0;
  const hours_awake = lastWake ? Math.min(48, (now - lastWake) / 3_600_000) : null;
  // The sleep that ended at that wake, when the band gave its start. Display only: the state still comes from the map.
  const lastSleep = sessions.find((s) => ms(s.wakeup_time ?? s.end_timestamp ?? 0) === lastWake);
  const onset = lastSleep ? ms(lastSleep.sleep_onset ?? lastSleep.start_timestamp ?? 0) : 0;
  const slept = lastWake && onset > 0 && onset < lastWake ? (lastWake - onset) / 3_600_000 : null;
  const sleep_hours = slept !== null && slept <= 24 ? slept : null;
  const effective_awake = hours_awake !== null && sleep_hours !== null ? hours_awake + Math.max(0, SLEEP_NEED_HOURS - sleep_hours) : null;

  const lastUpload = Math.max(0, ...(dev?.json?.devices ?? []).map((d) => d.last_data_uploaded_at_ts ?? 0));
  const age = (t: number | undefined) => (t ? Math.max(0, Math.round((now - t) / 60_000)) : null);
  const local = new Date(now + offset * 60_000);

  return {
    t: isoWithOffset(newestHr?.timestamp ?? now, offset),
    hr: hr === null ? null : Math.round(hr * 10) / 10,
    rmssd: newestHrv ? Math.round((newestHrv.hrv ?? 0) * 10) / 10 : null,
    steps,
    hours_awake: hours_awake === null ? null : Math.round(hours_awake * 10) / 10,
    sleep_hours: sleep_hours === null ? null : Math.round(sleep_hours * 10) / 10,
    effective_awake: effective_awake === null ? null : Math.round(effective_awake * 10) / 10,
    hour: local.getUTCHours() + local.getUTCMinutes() / 60,
    reading_age_minutes: age(newestHr?.timestamp),
    rmssd_age_minutes: age(newestHrv?.timestamp),
    last_upload_age_minutes: age(lastUpload || undefined),
    tz_offset_mins: offset,
  };
}
