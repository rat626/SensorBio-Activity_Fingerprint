// The one setting that switches between mock and real data:
//   NEXT_PUBLIC_DATA_SOURCE=mock  reads /data/mock/*.json (default)
//   NEXT_PUBLIC_DATA_SOURCE=real  reads /data/*.json, written by the state engine
export const DATA_SOURCE: "mock" | "real" = process.env.NEXT_PUBLIC_DATA_SOURCE === "real" ? "real" : "mock";

export const DATA_BASE = DATA_SOURCE === "real" ? "/data" : "/data/mock";

// Where the Room screen asks for the live band reading. With mock data it reads a
// static mock file so the Live dot can be seen without the API route.
export const LIVE_URL = process.env.NEXT_PUBLIC_LIVE_URL || (DATA_SOURCE === "real" ? "/api/now" : "/data/mock/live-now.json");

export const LIVE_ENABLED = process.env.NEXT_PUBLIC_LIVE !== "off";

// How often the Room screen asks for a new live reading.
export const LIVE_POLL_MS = Number(process.env.NEXT_PUBLIC_LIVE_POLL_MS) || 60_000;

// Optional: the day and person Replay opens on, for example 2026-12-03 and C.
// Left empty, Replay picks the day and person with the clearest workout-to-fatigue story.
export const REPLAY_DAY = process.env.NEXT_PUBLIC_REPLAY_DAY || null;
export const REPLAY_FOLLOW = process.env.NEXT_PUBLIC_REPLAY_FOLLOW || null;

// Sign-up, teams and account linking are on when the Clerk keys are set. Without them the
// site still works as the public sample.
export const AUTH_ENABLED = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export const SOURCES_URL = "https://github.com/rat626/SensorBio-Activity_Fingerprint/blob/main/engine/SOURCES.md";
