// Writes hand-made mock files in the shared contract shape to public/data/mock/.
// Everything here is invented for layout work. No participant data is involved.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data", "mock");
mkdirSync(out, { recursive: true });

let seed = 20261205;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const jitter = (v, pct) => v * (1 + (rnd() - 0.5) * 2 * pct);

const FEATURES = ["hr", "rmssd", "steps", "temp", "hours_awake"];
const scaling = {
  features: FEATURES,
  mean: { hr: 76, rmssd: 42, steps: 900, temp: 33.4, hours_awake: 8 },
  std: { hr: 16, rmssd: 18, steps: 1300, temp: 0.7, hours_awake: 5 },
};
const z = (m) => Object.fromEntries(FEATURES.map((f) => [f, +((m[f] - scaling.mean[f]) / scaling.std[f]).toFixed(3)]));

const N = (id, state, x, y, size, hr, rmssd, steps, temp, hours_awake) => {
  const means = { hr, rmssd, steps, temp, hours_awake };
  return { id, state, x, y, size, means, center: z(means) };
};
const nodes = [
  N("n1", "rested", 0.1, 0.34, 22, 58, 72, 60, 33.0, 2),
  N("n2", "rested", 0.2, 0.2, 16, 61, 66, 180, 33.2, 4),
  N("n3", "rested", 0.23, 0.5, 18, 64, 60, 320, 33.3, 6),
  N("n4", "rested", 0.35, 0.33, 12, 68, 54, 520, 33.4, 8),
  N("n5", "active", 0.5, 0.16, 12, 96, 36, 2300, 33.7, 7),
  N("n6", "active", 0.63, 0.08, 9, 112, 30, 3400, 33.9, 9),
  N("n7", "active", 0.77, 0.15, 7, 131, 24, 4800, 34.2, 10),
  N("n8", "recovering", 0.86, 0.36, 9, 98, 27, 420, 34.3, 11),
  N("n9", "recovering", 0.72, 0.44, 11, 90, 31, 300, 34.0, 12),
  N("n10", "recovering", 0.57, 0.5, 10, 83, 36, 240, 33.8, 12),
  N("n11", "fatigued", 0.76, 0.68, 10, 86, 24, 150, 33.6, 15),
  N("n12", "fatigued", 0.62, 0.8, 13, 88, 21, 120, 33.1, 17),
  N("n13", "fatigued", 0.46, 0.86, 8, 91, 18, 90, 32.9, 19),
  N("n14", "fatigued", 0.42, 0.66, 9, 80, 28, 200, 33.3, 14),
];
const edges = [
  ["n1", "n2"], ["n1", "n3"], ["n2", "n4"], ["n3", "n4"], ["n2", "n3"],
  ["n4", "n5"], ["n5", "n6"], ["n6", "n7"], ["n7", "n8"], ["n8", "n9"],
  ["n9", "n10"], ["n10", "n4"], ["n9", "n11"], ["n11", "n12"], ["n12", "n13"],
  ["n10", "n14"], ["n14", "n12"], ["n14", "n3"],
];
const map = {
  generated_at: "2026-12-05T23:00:00-06:00",
  states: [
    { key: "rested", label: "Rested", color: "#4c9f70" },
    { key: "active", label: "Active", color: "#3b82c4" },
    { key: "recovering", label: "Recovering", color: "#d9a441" },
    { key: "fatigued", label: "Fatigued", color: "#c0504d" },
  ],
  scaling,
  nodes,
  edges,
};

// Each person: wake hour, bed hour, workout hours, and how early fatigue sets in.
const plans = {
  A: { days: ["2026-12-04", "2026-12-05"], wake: 7, bed: 24, workouts: { "2026-12-04": [18], "2026-12-05": [14] }, tired: 9 },
  B: { days: ["2026-12-04", "2026-12-05"], wake: 6, bed: 22, workouts: { "2026-12-04": [7], "2026-12-05": [7] }, tired: 15 },
  C: { days: ["2026-12-04", "2026-12-05"], wake: 9, bed: 26, workouts: { "2026-12-05": [17, 18] }, tired: 13 },
  D: { days: ["2026-12-04", "2026-12-05"], wake: 8, bed: 23, workouts: {}, tired: 14 },
  E: { days: ["2026-12-04", "2026-12-05"], wake: 5, bed: 25, workouts: { "2026-12-04": [12] }, tired: 11 },
  F: { days: ["2026-12-05"], wake: 8, bed: 24, workouts: { "2026-12-05": [10] }, tired: 16 },
};

const dist = (c, r) => FEATURES.reduce((s, f) => s + (c[f] - r[f]) ** 2, 0);
const nearest = (state, reading) => {
  const zr = z(reading);
  return nodes.filter((n) => n.state === state).sort((a, b) => dist(a.center, zr) - dist(b.center, zr))[0];
};
const pad = (n) => String(n).padStart(2, "0");

const timeline = {};
for (const [alias, p] of Object.entries(plans)) {
  const rows = [];
  for (const day of p.days) {
    const lateBed = p.bed > 24 ? p.bed - 24 : 0; // still awake after midnight from the day before
    let sinceWorkout = 99;
    for (let h = 0; h < 24; h++) {
      const t = `${day}T${pad(h)}:00:00-06:00`;
      const asleep = h < p.wake && h >= lateBed ? true : h >= p.bed;
      if (asleep) {
        rows.push({ t, node: null, state: "asleep", hr: Math.round(jitter(54, 0.05)), rmssd: Math.round(jitter(70, 0.1)), steps: 0, workout: false, sleep_only_state: "asleep" });
        continue;
      }
      const awake = h < lateBed ? h + 24 - p.wake : h - p.wake;
      const workout = (p.workouts[day] || []).includes(h);
      sinceWorkout = workout ? 0 : sinceWorkout + 1;
      let state;
      if (workout) state = "active";
      else if (sinceWorkout <= 2) state = "recovering";
      else if (awake >= p.tired || (sinceWorkout <= 5 && awake >= p.tired - 4)) state = "fatigued";
      else if (rnd() < 0.12) state = "active";
      else state = "rested";
      const base = {
        rested: { hr: 64, rmssd: 60, steps: 260 },
        active: { hr: workout ? 124 : 98, rmssd: workout ? 25 : 35, steps: workout ? 4300 : 2400 },
        recovering: { hr: 94, rmssd: 29, steps: 340 },
        fatigued: { hr: 86, rmssd: 22, steps: 140 },
      }[state];
      const reading = {
        hr: Math.round(jitter(base.hr, 0.07)),
        rmssd: Math.round(jitter(base.rmssd, 0.12)),
        steps: Math.round(jitter(base.steps, 0.3)),
        temp: +jitter(33.5, 0.01).toFixed(1),
        hours_awake: awake,
      };
      const node = nearest(state, reading);
      rows.push({
        t, node: node.id, state,
        hr: reading.hr, rmssd: reading.rmssd, steps: reading.steps, workout,
        sleep_only_state: awake >= 15 ? "fatigued" : "rested",
      });
    }
  }
  timeline[alias] = rows;
}

const mode = (arr) => {
  const c = {};
  for (const s of arr) c[s] = (c[s] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};
const people = Object.entries(plans).map(([alias, p]) => ({
  alias,
  label: `Participant ${alias}`,
  days: p.days,
  usual_states: Array.from({ length: 24 }, (_, h) => mode(timeline[alias].filter((r) => +r.t.slice(11, 13) === h).map((r) => r.state))),
}));

const today = "2026-12-05";
const nowPeople = Object.keys(plans).map((alias) => {
  const rows = timeline[alias].filter((r) => r.t.startsWith(today));
  const last = rows[rows.length - 1];
  return { alias, node: last.node, state: last.state, hours_fatigued_today: rows.filter((r) => r.state === "fatigued").length };
});
const now = { as_of: "2026-12-05T23:00:00-06:00", people: nowPeople };

// What /api/now would return for the band wearer. Used only when the data source is mock.
const liveNow = {
  as_of: "2026-12-05T23:04:00-06:00",
  people: [{ alias: "F", node: "n10", state: "recovering", hours_fatigued_today: nowPeople.find((p) => p.alias === "F").hours_fatigued_today, live: true, reading_age_minutes: 2 }],
};

const write = (name, data) => writeFileSync(join(out, name), JSON.stringify(data, null, 1) + "\n");
write("map.json", map);
write("people.json", people);
write("timeline.json", timeline);
write("now.json", now);
write("live-now.json", liveNow);
console.log("mock files written to", out);
