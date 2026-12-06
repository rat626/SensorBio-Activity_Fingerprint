import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Local runs: pick up the server-side live settings from the repo-root .env (one
// level above web/), so the API key lives in one place and is never copied.
// Only these names are read, only for the server, and values already set win.
// On Vercel there is no such file and the project settings are used.
const rootEnv = path.join(process.cwd(), "..", ".env");
if (existsSync(rootEnv)) {
  const wanted = new Set(["SENSORBIO_API_KEY", "LIVE_PARTICIPANT", "LIVE_ALIAS"]);
  for (const line of readFileSync(rootEnv, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || !wanted.has(m[1]) || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Addresses from before the site had a home page keep working.
  async redirects() {
    return [
      { source: "/", has: [{ type: "query", key: "view", value: "map" }], destination: "/team?view=map", permanent: false },
      { source: "/replay", destination: "/team/replay", permanent: false },
      { source: "/room", destination: "/team", permanent: false },
    ];
  },
};

export default nextConfig;
