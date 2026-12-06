"use client";

import Link from "next/link";
import type { MapData, NowPerson, Person, Timeline, TimelineRow } from "@/lib/types";
import { dotText, personLabel, stateDef } from "@/lib/states";
import { attentionRank, headsUp, headsUpText, HORIZON_HOURS, isStaleAge, sleepyOutlook, type SleepyOutlook } from "@/lib/outlook";
import { sleepSummary } from "@/lib/insights";
import { dayOf, hourLabel, hourOf } from "@/lib/time";

// How much load a state means, heaviest first. Used to sort the board and the ranked list.
export const STATE_LOAD: Record<string, number> = { fatigued: 0, recovering: 1, active: 2, rested: 3, asleep: 4 };

export function sortByLoad(now: NowPerson[]): NowPerson[] {
  return [...now].sort(
    (a, b) =>
      (STATE_LOAD[a.state] ?? 5) - (STATE_LOAD[b.state] ?? 5) || b.hours_fatigued_today - a.hours_fatigued_today || a.alias.localeCompare(b.alias),
  );
}

const isStale = (p: NowPerson) => isStaleAge(p.reading_age_minutes, p.live);

export interface BoardRead {
  /** Heading for a tired stretch in the next few hours, in words, or null. */
  flag: { flag: string; why: string } | null;
  /** When severe sleepiness is expected if they stay awake, as a coarse bucket. */
  outlook: SleepyOutlook | null;
  stale: boolean;
}

/** What the board says about each person's next hours. Each person is read from their own hours only. */
export function readBoard(timeline: Timeline, now: NowPerson[]): Map<string, BoardRead> {
  return new Map(
    now.map((p) => {
      const rows = timeline[p.alias] ?? [];
      const h = headsUp(rows, p.state);
      // An old reading cannot say what the next few hours hold, only how things stood then.
      const old = isStale(p);
      const flag = h && (!old || h.kind === "now") ? headsUpText(h, HORIZON_HOURS, old) : null;
      // A live reading is newer than the rows, so the model is not carried forward from them.
      const outlook = p.live ? null : sleepyOutlook(rows, p.state, p.reading_age_minutes, p.live, sleepSummary(rows)?.bedHour ?? null);
      return [p.alias, { flag, outlook, stale: old }] as const;
    }),
  );
}

interface Props {
  map: MapData;
  people: Person[];
  timeline: Timeline;
  now: NowPerson[];
  day: string;
  /** Hour to mark as "now", or null when the day shown is not the snapshot day. */
  nowHour: number | null;
  /** Names to show in place of the public alias labels. Only ever the viewer's own private names. */
  names?: Record<string, string>;
  /** Where a row links to. Defaults to the public person page. */
  hrefFor?: (alias: string) => string;
  /** Marks every row as a sample member of a real team. */
  sample?: boolean;
}

export default function TeamBoard({ map, people, timeline, now, day, nowHour, names, hrefFor, sample }: Props) {
  const nameOf = (p: NowPerson) => names?.[p.alias] ?? personLabel(people, p.alias, p.label);
  const hours = Array.from({ length: 24 }, (_, h) => h);
  // Who looks to be heading for a tired stretch, from each person's own hours. Newest day only.
  const read = nowHour != null ? readBoard(timeline, now) : new Map<string, BoardRead>();
  const flags = new Map(now.map((p) => [p.alias, read.get(p.alias)?.flag ?? null] as const));
  // Soonest expected severe sleepiness first, then by how loaded the current state is.
  const byLoad = sortByLoad(now);
  const rows = nowHour != null ? [...byLoad].sort((a, b) => attentionRank(read.get(a.alias)?.outlook, STATE_LOAD[a.state] ?? 5) - attentionRank(read.get(b.alias)?.outlook, STATE_LOAD[b.state] ?? 5)) : byLoad;
  const flagged = rows.filter((p) => flags.get(p.alias));
  // Hours in Fatigued on the day shown: the snapshot's own count for the newest day, counted from the rows for an earlier one.
  const fatiguedHours = (p: NowPerson) =>
    nowHour != null ? (p.hours_fatigued_today ?? 0) : (timeline[p.alias] ?? []).filter((r) => dayOf(r.t) === day && r.state === "fatigued").length;
  // A column of zeros says nothing, so it is left out on a day when nobody had a Fatigued hour.
  const showHours = rows.some((p) => fatiguedHours(p) > 0);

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
                {nameOf(p)} ({flags.get(p.alias)!.flag.toLowerCase()})
              </span>
            ))}
      </p>
    )}
    <div className={`board${showHours ? "" : " no-hours"}`} role="table" aria-label="State of each person for each hour of the day">
      <div className="board-row board-head" role="row">
        <span role="columnheader">Person</span>
        <span className="board-cells board-axis" role="columnheader" aria-label="Hour of the day">
          {hours.map((h) => (
            <span key={h} className={h === nowHour ? "is-now" : undefined}>
              {h === nowHour ? "now" : h % 3 === 0 ? hourLabel(h, true) : ""}
            </span>
          ))}
        </span>
        <span role="columnheader"><span title="The state now, and when predicted sleepiness reaches severe if the person stays awake">{nowHour != null ? "State and outlook" : "State at newest reading"}</span></span>
        {showHours && (
          <span role="columnheader" className="board-hours-head" title="Hours in Fatigued on this day">
            Fatigued
          </span>
        )}
      </div>
      {rows.map((p) => {
        const byHour: (TimelineRow | undefined)[] = Array(24).fill(undefined);
        for (const r of timeline[p.alias] ?? []) if (dayOf(r.t) === day) byHour[hourOf(r.t)] = r;
        const current = stateDef(map, p.state);
        const name = nameOf(p);
        const stale = isStale(p);
        const flag = flags.get(p.alias);
        const outlook = read.get(p.alias)?.outlook ?? null;
        return (
          <Link key={p.alias} href={hrefFor ? hrefFor(p.alias) : `/person/${encodeURIComponent(p.alias)}`} className={`board-row board-person${flag ? " is-headsup" : ""}`} role="row">
            <span className="board-name" role="cell">
              <span className="avatar">{dotText(p.alias)}</span>
              <span className="board-name-text">
                {name}
                {p.live && <span className="badge badge-live">Live</span>}
                {sample && <span className="badge badge-sample">Sample</span>}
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
                    title={`${name}, ${hourLabel(h)}: ${state ? (p.live && h === nowHour && p.possibly_asleep ? p.possibly_asleep.label : stateDef(map, state).label) : "no reading"}${r?.workout ? ", workout" : ""}`}
                  />
                );
              })}
            </span>
            <span className="board-state" role="cell">
              {stale && outlook ? (
                // An old reading leads with when it was taken. The body state then comes second.
                <>
                  <span className="swatch swatch-old" title="No reading for more than 90 minutes" />
                  <span>
                    <strong title={outlook.likelyTired ? "Predicted sleepiness was 7 of 9 or more at that reading. The band has not synced since." : "The band has not synced since."}>{outlook.words}</strong>
                    <small className="board-outlook is-muted">
                      <span className="swatch swatch-mini" style={{ background: current.color }} />
                      {current.label} by heart readings then
                    </small>
                  </span>
                </>
              ) : p.possibly_asleep ? (
                // A live reading that looks like sleep: the band reports a sleep only after it ends.
                <>
                  <span className="swatch" style={{ background: current.color }} />
                  <span>
                    <strong>{p.possibly_asleep.label}</strong>
                    <small className="board-outlook is-muted" title={p.possibly_asleep.note}>
                      {p.measured_state && p.measured_state !== "asleep" ? (
                        <>
                          <span className="swatch swatch-mini" style={{ background: stateDef(map, p.measured_state).color }} />
                          If awake: {stateDef(map, p.measured_state).label}
                        </>
                      ) : (
                        "Hours awake not reliable for this reading"
                      )}
                    </small>
                  </span>
                </>
              ) : (
                <>
                  <span className="swatch" style={{ background: current.color }} />
                  <span>
                    <strong>{current.label}</strong>
                    {flag ? (
                      <small className="board-flag" title={flag.why}>
                        {flag.flag}
                      </small>
                    ) : outlook?.words ? (
                      <small
                        className={`board-outlook is-${outlook.tone}`}
                        title="If they stay awake, predicted sleepiness reaches 7 of 9 at about this time, which is more than 2 hours before their usual bedtime. From a group-average model, not a measurement."
                      >
                        {outlook.words}
                      </small>
                    ) : null}
                  </span>
                </>
              )}
            </span>
            {showHours && (
              <span className="board-hours" role="cell">
                <strong>{fatiguedHours(p)}</strong> h
              </span>
            )}
          </Link>
        );
      })}
    </div>
    </>
  );
}
