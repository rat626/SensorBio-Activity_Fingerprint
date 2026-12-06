"use client";

import Link from "next/link";
import type { MapData, NowPerson, Person, Timeline, TimelineRow } from "@/lib/types";
import { dotText, personLabel, stateDef } from "@/lib/states";
import { headsUp, headsUpText, HORIZON_HOURS } from "@/lib/outlook";
import { dayOf, hourLabel, hourOf } from "@/lib/time";

// How much load a state means, heaviest first. Used to sort the board and the ranked list.
export const STATE_LOAD: Record<string, number> = { fatigued: 0, recovering: 1, active: 2, rested: 3, asleep: 4 };

export function sortByLoad(now: NowPerson[]): NowPerson[] {
  return [...now].sort(
    (a, b) =>
      (STATE_LOAD[a.state] ?? 5) - (STATE_LOAD[b.state] ?? 5) || b.hours_fatigued_today - a.hours_fatigued_today || a.alias.localeCompare(b.alias),
  );
}

const isStale = (p: NowPerson) => !p.live && (p.reading_age_minutes ?? 0) >= 90;

interface Props {
  map: MapData;
  people: Person[];
  timeline: Timeline;
  now: NowPerson[];
  day: string;
  /** Hour to mark as "now", or null when the day shown is not the snapshot day. */
  nowHour: number | null;
}

export default function TeamBoard({ map, people, timeline, now, day, nowHour }: Props) {
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const rows = sortByLoad(now);
  // Who looks to be heading for a tired stretch, from each person's own hours. Today's view only.
  const flags = new Map(
    rows.map((p) => {
      const h = nowHour != null ? headsUp(timeline[p.alias] ?? [], p.state) : null;
      // An old reading cannot say what the next few hours hold, only how things stood then.
      const old = isStale(p);
      return [p.alias, h && (!old || h.kind === "now") ? headsUpText(h, HORIZON_HOURS, old) : null] as const;
    }),
  );
  const flagged = rows.filter((p) => flags.get(p.alias));

  return (
    <>
    {nowHour != null && (
      <p className={`board-headsup${flagged.length ? " has-flags" : ""}`} role="status">
        <strong>Heading for a tired stretch in the next {HORIZON_HOURS} hours:</strong>{" "}
        {flagged.length === 0
          ? "nobody right now."
          : flagged.map((p, i) => (
              <span key={p.alias}>
                {i > 0 ? "; " : ""}
                {personLabel(people, p.alias, p.label)} ({flags.get(p.alias)!.flag.toLowerCase()})
              </span>
            ))}
      </p>
    )}
    <div className="board" role="table" aria-label="State of each person for each hour of the day">
      <div className="board-row board-head" role="row">
        <span role="columnheader">Person</span>
        <span className="board-cells board-axis" role="columnheader" aria-label="Hour of the day">
          {hours.map((h) => (
            <span key={h} className={h === nowHour ? "is-now" : undefined}>
              {h === nowHour ? "now" : h % 3 === 0 ? hourLabel(h, true) : ""}
            </span>
          ))}
        </span>
        <span role="columnheader">State now</span>
        <span role="columnheader" className="board-hours-head" title="Hours in Fatigued today">
          Fatigued
        </span>
      </div>
      {rows.map((p) => {
        const byHour: (TimelineRow | undefined)[] = Array(24).fill(undefined);
        for (const r of timeline[p.alias] ?? []) if (dayOf(r.t) === day) byHour[hourOf(r.t)] = r;
        const current = stateDef(map, p.state);
        const name = personLabel(people, p.alias, p.label);
        const stale = isStale(p);
        const flag = flags.get(p.alias);
        return (
          <Link key={p.alias} href={`/person/${encodeURIComponent(p.alias)}`} className={`board-row board-person${flag ? " is-headsup" : ""}`} role="row">
            <span className="board-name" role="cell">
              <span className="avatar">{dotText(p.alias)}</span>
              <span className="board-name-text">
                {name}
                {p.live && <span className="badge badge-live">Live</span>}
              </span>
            </span>
            <span className="board-cells" role="cell">
              {hours.map((h) => {
                const r = byHour[h];
                // A live reading is newer than the snapshot, so it takes the "now" column.
                const state = p.live && h === nowHour ? p.state : (r?.state ?? null);
                return (
                  <span
                    key={h}
                    className={`board-cell${state ? "" : " is-empty"}${h === nowHour ? " is-now" : ""}${r?.workout ? " is-workout" : ""}`}
                    style={state ? { background: stateDef(map, state).color } : undefined}
                    title={`${name}, ${hourLabel(h)}: ${state ? stateDef(map, state).label : "no reading"}${r?.workout ? ", workout" : ""}`}
                  />
                );
              })}
            </span>
            <span className="board-state" role="cell">
              <span className="swatch" style={{ background: current.color }} />
              <span>
                <strong>{current.label}</strong>
                {stale && <small> {Math.round((p.reading_age_minutes ?? 0) / 60)} h ago</small>}
                {flag && (
                  <small className="board-flag" title={flag.why}>
                    {flag.flag}
                  </small>
                )}
              </span>
            </span>
            <span className="board-hours" role="cell">
              <strong>{p.hours_fatigued_today}</strong> h
            </span>
          </Link>
        );
      })}
    </div>
    </>
  );
}
