import { promises as fs } from "node:fs";
import path from "node:path";
import type { MapFile } from "./place";

const DIRS = process.env.NEXT_PUBLIC_DATA_SOURCE === "real" ? ["public/data", "public/data/mock"] : ["public/data/mock", "public/data"];

let cached: MapFile | null = null;

/** map.json as the site serves it: from disk, or over HTTP when the files are not bundled with the function. */
export async function loadMapFile(origin: string): Promise<MapFile | null> {
  if (cached) return cached;
  for (const dir of DIRS) {
    try {
      cached = JSON.parse(await fs.readFile(path.join(process.cwd(), dir, "map.json"), "utf8")) as MapFile;
      return cached;
    } catch {
      /* try the next place */
    }
  }
  for (const dir of DIRS) {
    try {
      const r = await fetch(`${origin}/${dir.replace(/^public\//, "")}/map.json`, { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (r.ok) {
        cached = (await r.json()) as MapFile;
        return cached;
      }
    } catch {
      /* try the next place */
    }
  }
  return null;
}
