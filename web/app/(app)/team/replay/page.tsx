"use client";

import { useEffect, useMemo, useState } from "react";
import ColorBy, { ClockNote, type ColorMode } from "@/components/ColorBy";
import { Loading } from "@/components/Shell";
import StateMap from "@/components/StateMap";
import { useData } from "@/lib/data";
import { REPLAY_DAY, REPLAY_FOLLOW } from "@/lib/config";
import { pickReplayStory, stateDef } from "@/lib/states";
import { dayLabel, dayOf, hourLabel, hourOf } from "@/lib/time";
import type { AllData, Placement, TimelineRow } from "@/lib/types";

const SPEEDS = [
  { label: "Slow", ms: 2000 },
  { label: "Normal", ms: 1200 },
  { label: "Fast", ms: 600 },
];

/** Rows of one day, indexed by alias then hour. */
function rowsForDay(data: AllData, day: string) {
  const out: Record<string, (TimelineRow | undefined)[]> = {};
  for (const [alias, rows] of Object.entries(data.timeline)) {
    const byHour: (TimelineRow | undefined)[] = Array(24).fill(undefined);
    for (const r of rows) if (dayOf(r.t) === day) byHour[hourOf(r.t)] = r;
    out[alias] = byHour;
  }
  return out;
}

export default function ReplayPage() {
  const { data, error } = useData();
  const [day, setDay] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null | undefined>(undefined);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [colorBy, setColorBy] = useState<ColorMode>("state");

  const days = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const rows of Object.values(data.timeline)) for (const r of rows) set.add(dayOf(r.t));
    return [...set].sort();
  }, [data]);

  // Open on the day and person with the clearest workout-to-fatigue story, unless the settings name one.
  const story = useMemo(() => (data ? pickReplayStory(data.timeline) : null), [data]);
  const defaultDay = REPLAY_DAY && days.includes(REPLAY_DAY) ? REPLAY_DAY : (story?.day ?? days[days.length - 1] ?? null);
  const activeDay = day ?? defaultDay;

  const byAlias = useMemo(() => (data && activeDay ? rowsForDay(data, activeDay) : {}), [data, activeDay]);

  const hours = useMemo(() => {
    const hs: number[] = [];
    for (let h = 0; h < 24; h++) if (Object.values(byAlias).some((rows) => rows[h])) hs.push(h);
    return hs;
  }, [byAlias]);

  // Follow the story's person on the story's day, otherwise whoever has a workout and the most Fatigued hours.
  const defaultFocus = useMemo(() => {
    if (REPLAY_FOLLOW && byAlias[REPLAY_FOLLOW]?.some(Boolean)) return REPLAY_FOLLOW;
    if (story && story.day === activeDay && story.alias) return story.alias;
    let best: string | null = null;
    let bestScore = -1;
    for (const [alias, rows] of Object.entries(byAlias)) {
      if (!rows.some((r) => r?.workout)) continue;
      const score = rows.filter((r) => r?.state === "fatigued").length;
      if (score > bestScore) {
        best = alias;
        bestScore = score;
      }
    }
    return best;
  }, [byAlias, story, activeDay]);
  const activeFocus = focus === undefined ? defaultFocus : focus;

  const last = Math.max(hours.length - 1, 0);
  const at = Math.min(idx, last);
  const hour = hours[at] ?? 0;

  useEffect(() => {
    if (!playing) return;
    if (at >= last) {
      setPlaying(false);
      return;
    }
    const id = setTimeout(() => setIdx(at + 1), SPEEDS[speed].ms);
    return () => clearTimeout(id);
  }, [playing, at, last, speed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "BUTTON") return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight") setIdx((i) => Math.min(i + 1, last));
      else if (e.key === "ArrowLeft") setIdx((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last]);

  if (!data || !activeDay) return <Loading error={error} />;
  const { map, people } = data;
  const order = people.map((p) => p.alias);

  const placements: Placement[] = [];
  for (const alias of order) {
    const r = byAlias[alias]?.[hour];
    if (r) placements.push({ alias, node: r.node, state: r.state });
  }

  const focusRows = activeFocus ? (byAlias[activeFocus] ?? []) : [];
  const focusRow = focusRows[hour];
  const trail: string[] = [];
  for (const h of hours.slice(0, at + 1)) {
    const n = focusRows[h]?.node;
    if (n && trail[trail.length - 1] !== n) trail.push(n);
  }
  const focusLabel = people.find((p) => p.alias === activeFocus)?.label;

  const toggle = () => {
    if (!playing && at >= last) setIdx(0);
    setPlaying(!playing);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Sample team</p>
          <h1>Replay a day</h1>
          <p className="sub">One recorded day, hour by hour. Press play and watch the dots move across the map.</p>
        </div>
        <ColorBy map={map} mode={colorBy} onChange={setColorBy} />
      </header>
      {colorBy === "clock" && <ClockNote />}
    <section className="panel replay">

      <div className="replay-stage">
        <div className="replay-clock" aria-live="off">
          <span className="clock-time">{hourLabel(hour)}</span>
          <span className="clock-day">{dayLabel(activeDay)}</span>
        </div>
        <StateMap map={map} placements={placements} order={order} focus={activeFocus} trail={trail} colorBy={colorBy} />
      </div>

      <p className="map-key">
        <strong>Key:</strong> colour is the state, a bigger circle holds more hours, a line joins circles whose hours look alike. The dots move to the circle
        that best fits each person&apos;s numbers at the hour shown. Position is not time of day.
      </p>

      <p className="replay-caption" aria-live="polite">
        {activeFocus && focusRow ? (
          <>
            <span className="swatch" style={{ background: stateDef(map, focusRow.state).color }} />
            <strong>{focusLabel}</strong>&nbsp;is {stateDef(map, focusRow.state).label}
            {focusRow.workout ? " during a workout" : ""}
            {focusRow.hr != null ? `, heart rate ${Math.round(focusRow.hr)} bpm` : ""}
            {focusRow.rmssd != null ? `, HRV ${Math.round(focusRow.rmssd)} ms` : ""}.
          </>
        ) : activeFocus ? (
          <>No reading for {focusLabel} at this hour.</>
        ) : (
          <>Pick someone to follow to see their path on the map.</>
        )}
      </p>

      <div className="replay-controls">
        <button type="button" className="btn btn-primary" onClick={toggle}>
          {playing ? "Pause" : at >= last ? "Play again" : "Play"}
        </button>
        <div className="scrub">
          <input
            type="range"
            min={0}
            max={last}
            step={1}
            value={at}
            aria-label="Hour of the day"
            aria-valuetext={hourLabel(hour)}
            onChange={(e) => {
              setIdx(Number(e.target.value));
              setPlaying(false);
            }}
          />
          <div className="scrub-strip" aria-hidden="true">
            {hours.map((h, i) => {
              const r = focusRows[h];
              return (
                <span
                  key={h}
                  className={`scrub-cell${i === at ? " is-now" : ""}${r?.workout ? " is-workout" : ""}`}
                  style={{ background: activeFocus ? stateDef(map, r?.state).color : "#e3e5ea" }}
                />
              );
            })}
          </div>
          <div className="scrub-ticks" aria-hidden="true">
            <span>{hourLabel(hours[0] ?? 0)}</span>
            <span>{hourLabel(hours[Math.floor(last / 2)] ?? 0)}</span>
            <span>{hourLabel(hours[last] ?? 0)}</span>
          </div>
        </div>
      </div>

      <div className="replay-options">
        <label>
          Day
          <select
            value={activeDay}
            onChange={(e) => {
              setDay(e.target.value);
              setFocus(undefined);
              setIdx(0);
              setPlaying(false);
            }}
          >
            {days.map((d) => (
              <option key={d} value={d}>
                {dayLabel(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Follow
          <select value={activeFocus ?? ""} onChange={(e) => setFocus(e.target.value || null)}>
            <option value="">Nobody</option>
            {people
              .filter((p) => byAlias[p.alias]?.some(Boolean))
              .map((p) => (
                <option key={p.alias} value={p.alias}>
                  {p.label}
                </option>
              ))}
          </select>
        </label>
        <label>
          Speed
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
    </div>
  );
}
