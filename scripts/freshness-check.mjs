#!/usr/bin/env node
// Freshness check for the Sensor Bio REST API.
//
// Usage (from the repo root, where .env holds SENSORBIO_API_KEY):
//   node scripts/freshness-check.mjs              # picks the most recently synced member
//   node scripts/freshness-check.mjs "Some Name"  # or set LIVE_PARTICIPANT
//
// It never prints the key, names or emails. Members are shown by position and
// the last 4 characters of their id only.

import http2 from "node:http2";
import fs from "node:fs";
import path from "node:path";

const API = "https://api.sensorbio.com";

function loadEnv() {
  for (const f of [".env", ".env.local", "web/.env.local"]) {
    const p = path.resolve(process.cwd(), f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  }
}
loadEnv();

const KEY = process.env.SENSORBIO_API_KEY;
if (!KEY) {
  console.log("RESULT: SENSORBIO_API_KEY is not set (looked in the environment and .env). Nothing was called.");
  process.exit(2);
}

let session;
function h2() {
  if (!session || session.closed || session.destroyed) {
    session = http2.connect(API);
    session.on("error", () => {});
  }
  return session;
}
function get(pathname, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString();
  const full = qs ? `${pathname}?${qs}` : pathname;
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = h2().request({ ":method": "GET", ":path": full, authorization: `APIKey ${KEY}`, accept: "application/json" });
    let status = 0;
    const chunks = [];
    req.on("response", (h) => (status = h[":status"]));
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
      resolve({ status, json, bytes: text.length, ms: Date.now() - t0, text: json ? undefined : text.slice(0, 200) });
    });
    req.on("error", (e) => resolve({ status: 0, json: null, bytes: 0, ms: Date.now() - t0, text: String(e.message || e) }));
    req.setTimeout(20000, () => req.close());
    req.end();
  });
}

const SAFE_STR = new Set(["state", "type", "time", "name", "stage", "text", "granularity", "date", "unit", "stage", "likely_name", "_workout_name"]);
function shape(v, key = "", depth = 0) {
  if (v === null || v === undefined) return v;
  if (Array.isArray(v)) return v.length ? [`len ${v.length}`, shape(v[0], key, depth + 1), ...(v.length > 1 ? ["last:", shape(v[v.length - 1], key, depth + 1)] : [])] : [];
  if (typeof v === "object") {
    if (depth > 5) return "{…}";
    const o = {};
    for (const k of Object.keys(v)) o[k] = shape(v[k], k, depth + 1);
    return o;
  }
  if (typeof v === "string") return SAFE_STR.has(key) ? v : `<string ${v.length}>`;
  return v;
}
const ageMin = (ms) => (ms ? Math.round((Date.now() - ms) / 60000) : null);
const toMs = (t) => (t && t < 1e11 ? t * 1000 : t);
const show = (label, r, extra = "") => console.log(`\n== ${label}: HTTP ${r.status}, ${r.bytes} bytes, ${r.ms} ms ${extra}\n${r.json ? JSON.stringify(shape(r.json)) : r.text || "(empty body)"}`);

async function main() {
  const now = Date.now();
  console.log(`Freshness check at ${new Date(now).toISOString()} (key loaded: yes, value hidden)`);

  // plain fetch probe: tells us whether HTTP/1.1 clients get 464
  try {
    const r = await fetch(`${API}/v1/organizations/users/ids`, { headers: { Authorization: `APIKey ${KEY}` } });
    console.log(`fetch() probe (may be HTTP/1.1): HTTP ${r.status}`);
  } catch (e) {
    console.log(`fetch() probe failed: ${e.message}`);
  }

  // members
  const users = [];
  for (let page = 1; page <= 10; page++) {
    const r = await get("/v1/organizations/users", { page, items_per_page: 100 });
    if (page === 1) console.log(`\n== organizations/users: HTTP ${r.status}, pagination ${JSON.stringify(r.json?.pagination ?? null)}, user keys ${JSON.stringify(Object.keys(r.json?.users?.[0] ?? {}))}`);
    if (r.status !== 200 || !r.json?.users?.length) { if (page === 1 && r.status !== 200) console.log(r.text); break; }
    users.push(...r.json.users);
    const pages = r.json.pagination?.availabe_pages ?? r.json.pagination?.available_pages ?? 1;
    if (page >= pages) break;
  }
  console.log(`members listed: ${users.length}`);
  if (!users.length) return;

  // last upload per member
  const rows = [];
  const queue = users.map((u, i) => ({ u, i }));
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = queue.shift()); ) {
      const r = await get("/v1/device-info", { user_id: job.u.id });
      const devs = r.json?.devices ?? [];
      const last = Math.max(0, ...devs.map((d) => d.last_data_uploaded_at_ts || 0));
      rows.push({ i: job.i, id: job.u.id, status: r.status, devices: devs.map((d) => d.type), last, battery: devs[0]?.battery_percentage });
    }
  }));
  rows.sort((a, b) => b.last - a.last);
  console.log("\n== most recent uploads (device-info), newest first");
  for (const r of rows.slice(0, 10)) console.log(`member #${r.i} (…${String(r.id).slice(-4)}): last upload ${r.last ? ageMin(r.last) + " min ago" : "never"}, devices ${JSON.stringify(r.devices)}, battery ${r.battery ?? "?"}`);
  console.log(`members with any upload: ${rows.filter((r) => r.last).length}; within 24 h: ${rows.filter((r) => r.last && now - r.last < 864e5).length}; within 1 h: ${rows.filter((r) => r.last && now - r.last < 36e5).length}`);

  // target
  const want = (process.argv[2] || process.env.LIVE_PARTICIPANT || "").trim().toLowerCase();
  let target = null;
  if (want) {
    const idx = users.findIndex((u) => [u.name, u.email, u.id].some((s) => String(s || "").toLowerCase() === want)) ;
    const idx2 = idx >= 0 ? idx : users.findIndex((u) => String(u.name || "").toLowerCase().includes(want));
    if (idx2 >= 0) target = rows.find((r) => r.i === idx2);
    console.log(`\nLIVE_PARTICIPANT is set: ${target ? "matched member #" + target.i : "NO MATCH among member names"}`);
  }
  if (!target) { target = rows[0]; console.log(`\nUsing the most recently synced member #${target.i} for the probes`); }
  const user_id = target.id;

  const r1 = await get("/v1/timeseries/biometrics/cm", { user_id, start_timestamp_ms: now - 2 * 36e5, end_timestamp_ms: now - 1000 });
  show("timeseries/biometrics/cm (last 2 h)", r1);
  const cm = r1.json?.data ?? [];
  if (cm.length) console.log(`cm newest point: ${ageMin(Math.max(...cm.map((d) => d.timestamp_ms)))} min old; with hr ${cm.filter((d) => d.hr_bpm).length}, with hrv ${cm.filter((d) => d.hrv_ms).length}, with ibi ${cm.filter((d) => d.ibi_ms).length}`);

  const r1b = await get("/v1/timeseries/biometrics/cm", { user_id, start_timestamp_ms: now - 6 * 36e5, end_timestamp_ms: now - 1000, metric_filter: "heart_rate" });
  const cmb = r1b.json?.data ?? [];
  console.log(`\n== cm heart_rate only, last 6 h: HTTP ${r1b.status}, ${cmb.length} points${cmb.length ? ", newest " + ageMin(Math.max(...cmb.map((d) => d.timestamp_ms))) + " min old" : ""}`);

  const r2 = await get("/v1/biometrics", { user_id, "last-timestamp": now - 30 * 60000, limit: 50 });
  show("biometrics (after now-30min, limit 50)", r2);
  // page through the last 6 h to learn cadence and how often HRV is present
  let cursor = now - 6 * 36e5, all = [];
  for (let p = 0; p < 30; p++) {
    const r = await get("/v1/biometrics", { user_id, "last-timestamp": cursor, limit: 50 });
    const d = r.json?.data ?? [];
    if (!d.length) break;
    all.push(...d);
    const last = Math.max(...d.map((x) => toMs(x.timestamp)));
    if (last <= cursor) break;
    cursor = last;
  }
  const newest = (f) => { const xs = all.filter(f); return xs.length ? ageMin(Math.max(...xs.map((d) => toMs(d.timestamp)))) + " min old" : "none"; };
  console.log(`\nbiometrics last 6 h: ${all.length} rows; newest ${newest(() => true)}; with bpm>0 ${all.filter((d) => d.bpm > 0).length} (newest ${newest((d) => d.bpm > 0)}); with hrv>0 ${all.filter((d) => d.hrv > 0).length} (newest ${newest((d) => d.hrv > 0)}); states ${JSON.stringify([...new Set(all.map((d) => d.state))])}`);
  const hv = all.filter((d) => d.hrv > 0).slice(-3);
  console.log(`last rows with hrv: ${JSON.stringify(hv.map((d) => ({ age_min: ageMin(toMs(d.timestamp)), bpm: d.bpm, hrv: d.hrv, state: d.state })))}`);
  console.log(`last 5 rows: ${JSON.stringify(all.slice(-5).map((d) => ({ age_min: ageMin(toMs(d.timestamp)), bpm: d.bpm, hrv: d.hrv, brpm: d.brpm, state: d.state })))}`);

  for (const lt of [now - 2 * 36e5, Math.floor((now - 2 * 36e5) / 1000)]) {
    const r3 = await get("/v1/steps", { user_id, "last-timestamp": lt, limit: 50 });
    show(`steps (last-timestamp=${lt < 1e11 ? "seconds" : "ms"}, 2 h back)`, r3);
    const st = r3.json?.data ?? [];
    if (st.length) console.log(`steps: ${st.length} rows, newest ${ageMin(Math.max(...st.map((d) => toMs(d.timestamp))))} min old, has next: ${Boolean(r3.json?.links?.next)}`);
  }

  const local = new Date(now - 6 * 36e5); // Central standard time
  const today = local.toISOString().slice(0, 10);
  show(`step/details day ${today}`, await get("/v1/step/details", { user_id, date: today, granularity: "day" }));
  show(`sleep ${today}`, await get("/v1/sleep", { user_id, date: today }));
  show(`sleep/details/day ${today}`, await get("/v1/sleep/details/day", { user_id, date: today }));
  show(`scores ${today}`, await get("/v1/scores", { user_id, date: today }));
  show("activities (after now-48h, limit 10)", await get("/v1/activities", { user_id, "last-timestamp": now - 48 * 36e5, limit: 10 }));
  show("timeseries/activity-normalized (last 1 h)", await get("/v1/timeseries/activity-normalized", { user_id, start_timestamp_ms: now - 36e5, end_timestamp_ms: now - 1000 }));

  console.log("\nRESULT: done");
}

main().catch((e) => console.log("RESULT: failed:", e.message)).finally(() => { try { session?.close(); } catch {} });
