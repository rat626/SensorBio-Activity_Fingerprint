"use client";

import { useEffect, useState } from "react";
import { DATA_BASE } from "./config";
import type { AllData, MapData, NowData, Person, Timeline } from "./types";

async function getJson<T>(name: string): Promise<T> {
  const res = await fetch(`${DATA_BASE}/${name}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${name} could not be loaded (${res.status})`);
  return res.json() as Promise<T>;
}

let cached: Promise<AllData> | null = null;

export function loadAll(): Promise<AllData> {
  if (!cached) {
    cached = Promise.all([
      getJson<MapData>("map.json"),
      getJson<Person[]>("people.json"),
      getJson<Timeline>("timeline.json"),
      getJson<NowData>("now.json"),
    ]).then(([map, people, timeline, now]) => ({ map, people, timeline, now }));
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}

export function useData(): { data: AllData | null; error: string | null } {
  const [data, setData] = useState<AllData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadAll().then(
      (d) => alive && setData(d),
      (e) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, []);
  return { data, error };
}
