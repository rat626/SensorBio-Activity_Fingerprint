"use client";

import type { MapData, StateKey, TimelineRow } from "@/lib/types";
import { stateDef } from "@/lib/states";
import { hourLabel } from "@/lib/time";

export const disagrees = (r: TimelineRow | undefined) =>
  !!r && r.sleep_only_state != null && r.sleep_only_state !== r.state;

interface Props {
  map: MapData;
  /** 24 slots, one per hour of the day. Empty slots have no reading. */
  rows: (TimelineRow | undefined)[];
  selected: number | null;
  onSelect: (hour: number) => void;
}

export default function DayStrip({ map, rows, selected, onSelect }: Props) {
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const hasBaseline = rows.some((r) => r?.sleep_only_state != null);
  const cellTitle = (h: number, state: StateKey | null | undefined) => `${hourLabel(h)}: ${stateDef(map, state).label}`;

  return (
    <div className="strip">
      <div className="strip-caption">Measured state, hour by hour</div>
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
        <li>
          <span className="mark-workout" /> Workout
        </li>
        {hasBaseline && (
          <li>
            <span className="key-outline" /> Outlined: the sleep-only estimate disagrees
          </li>
        )}
        <li>
          <span className="key-empty" /> No reading yet
        </li>
      </ul>
    </div>
  );
}
