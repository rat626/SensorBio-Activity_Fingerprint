"use client";

import type { MapData, StateKey, TimelineRow } from "@/lib/types";
import { stateDef } from "@/lib/states";
import type { Occurrence } from "@/lib/ics";
import { hourLabel, minutesLabel } from "@/lib/time";

export interface StripEvent {
  occ: Occurrence;
  lane: number;
  /** Hours of this event in which the person is usually Fatigued. */
  flaggedHours: number[];
}

export const disagrees = (r: TimelineRow | undefined) =>
  !!r && r.sleep_only_state != null && r.sleep_only_state !== r.state;

interface Props {
  map: MapData;
  /** 24 slots, one per hour of the day. Empty slots have no reading. */
  rows: (TimelineRow | undefined)[];
  selected: number | null;
  onSelect: (hour: number) => void;
  events?: StripEvent[];
  /** Usual state per hour. Drawn instead of readings on a day that has none yet. */
  forecast?: (StateKey | null)[] | null;
  /** What a flagged event means, when it is not "usually Fatigued". */
  flagNote?: string;
}

export default function DayStrip({ map, rows, selected, onSelect, events = [], forecast = null, flagNote }: Props) {
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const hasBaseline = rows.some((r) => r?.sleep_only_state != null);
  const cellTitle = (h: number, state: StateKey | null | undefined) => `${hourLabel(h)}: ${stateDef(map, state).label}`;

  const timed = events.filter((e) => !e.occ.allDay);
  const allDay = events.filter((e) => e.occ.allDay);
  const lanes = timed.reduce((n, e) => Math.max(n, e.lane + 1), 0);

  return (
    <div className="strip">
      {events.length > 0 && (
        <div className="strip-events">
          <div className="strip-caption">Calendar</div>
          {allDay.length > 0 && (
            <div className="event-allday">
              {allDay.map((e) => (
                <span key={e.occ.id} className="chip chip-small">
                  All day: {e.occ.summary}
                </span>
              ))}
            </div>
          )}
          {lanes > 0 && (
            <div className="event-lanes" style={{ height: lanes * 26 }}>
              {timed.map((e) => (
                <span
                  key={e.occ.id}
                  className={`event-bar${e.flaggedHours.length ? " is-flagged" : ""}`}
                  title={`${e.occ.summary}, ${minutesLabel(e.occ.startMin)} to ${minutesLabel(e.occ.endMin)}${e.flaggedHours.length ? `. ${flagNote ?? "Usually Fatigued then."}` : ""}`}
                  style={{
                    left: `${(e.occ.startMin / 1440) * 100}%`,
                    width: `${Math.max(((e.occ.endMin - e.occ.startMin) / 1440) * 100, 1.2)}%`,
                    top: e.lane * 26,
                  }}
                >
                  {e.flaggedHours.length > 0 && <span className="event-flag" aria-hidden="true">!</span>}
                  <span className="event-text">{e.occ.summary}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="strip-caption">{forecast ? "Usual state at each hour (rough forecast, no readings for this day)" : "Measured state, hour by hour"}</div>
      <div className="strip-row strip-marks" aria-hidden="true">
        {hours.map((h) => (
          <span key={h} className="mark-slot">
            {rows[h]?.workout && <span className="mark-workout" title="Workout" />}
          </span>
        ))}
      </div>
      <div className="strip-row strip-main" role="group" aria-label="State for each hour of the day">
        {hours.map((h) => {
          const r = rows[h];
          const s = stateDef(map, r?.state);
          if (forecast) {
            const f = forecast[h];
            return (
              <span
                key={h}
                className={`cell is-forecast${f ? "" : " is-empty"}`}
                title={f ? `${hourLabel(h)}: usually ${stateDef(map, f).label}` : `${hourLabel(h)}: no usual state`}
                style={f ? { background: stateDef(map, f).color } : undefined}
              />
            );
          }
          return (
            <button
              key={h}
              type="button"
              disabled={!r}
              title={cellTitle(h, r?.state)}
              aria-label={`${cellTitle(h, r?.state)}${r?.workout ? ", workout" : ""}${disagrees(r) ? ", sleep-only estimate disagrees" : ""}`}
              aria-pressed={selected === h}
              className={`cell${r ? "" : " is-empty"}${disagrees(r) ? " is-disagree" : ""}${selected === h ? " is-selected" : ""}`}
              style={r ? { background: s.color } : undefined}
              onClick={() => onSelect(h)}
              onMouseEnter={() => r && onSelect(h)}
            />
          );
        })}
      </div>
      {hasBaseline && (
        <>
          <div className="strip-caption strip-caption-thin">Sleep-only estimate</div>
          <div className="strip-row strip-thin" aria-hidden="true">
            {hours.map((h) => {
              const r = rows[h];
              return (
                <span
                  key={h}
                  className={`cell-thin${r?.sleep_only_state ? "" : " is-empty"}`}
                  title={r?.sleep_only_state ? cellTitle(h, r.sleep_only_state) : undefined}
                  style={r?.sleep_only_state ? { background: stateDef(map, r.sleep_only_state).color } : undefined}
                />
              );
            })}
          </div>
        </>
      )}
      <div className="strip-row strip-axis" aria-hidden="true">
        {hours.map((h) => (
          <span key={h}>{h % 3 === 0 ? hourLabel(h, true) : ""}</span>
        ))}
      </div>
      <ul className="strip-key">
        {!forecast && (
          <li>
            <span className="mark-workout" /> Workout
          </li>
        )}
        {events.length > 0 && (
          <li>
            <span className="event-flag">!</span> {flagNote ? "Event in hours with predicted sleepiness of 7 or more" : "Event in hours this person is usually Fatigued"}
          </li>
        )}
        {hasBaseline && (
          <li>
            <span className="key-outline" /> Outlined: the sleep-only estimate disagrees
          </li>
        )}
        <li>
          <span className="key-empty" /> {forecast ? "No usual state" : "No reading"}
        </li>
      </ul>
    </div>
  );
}
