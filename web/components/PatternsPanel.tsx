"use client";

import type { Band, Patterns, SignalsData } from "@/lib/signals";
import { stateDef } from "@/lib/states";
import type { MapData } from "@/lib/types";

/** Where a range sits on a fixed scale, so two states can be compared by eye. */
function RangeBar({ band, min, max, color }: { band: Band; min: number; max: number; color: string }) {
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  return (
    <span className="range-bar" aria-hidden="true">
      <span className="range-fill" style={{ left: at(band.low), width: `calc(${at(band.high)} - ${at(band.low)})`, background: color }} />
      <span className="range-mid" style={{ left: at(band.median) }} />
    </span>
  );
}

interface Props {
  map: MapData;
  patterns: Patterns;
  /** The fixed small print and the hold-out figure, from signals.json. */
  data: SignalsData;
  me: boolean;
  name: string;
  /** Said under the headline, for example where these ranges were worked out. */
  note?: string;
}

/**
 * A person's own normal range in each state, learned as the band is worn. A state shows
 * "still collecting" until it has enough hours. The words are the engine's.
 */
export default function PatternsPanel({ map, patterns, data, me, name, note }: Props) {
  const ready = patterns.states.filter((s) => s.ready && s.hr);
  const lows = ready.map((s) => s.hr!.low);
  const highs = ready.map((s) => s.hr!.high);
  const min = Math.floor((Math.min(...lows, 50) - 5) / 10) * 10;
  const max = Math.ceil((Math.max(...highs, 100) + 5) / 10) * 10;
  const check = data.summary?.patterns;
  const method = data.pattern_method;
  return (
    <section className="panel patterns" id="patterns" aria-label="Patterns">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{me ? "Your patterns" : `${name}'s patterns`}</p>
          <h2>{patterns.headline}</h2>
          {patterns.latest?.text && <p className="lead">{patterns.latest.text}</p>}
          {patterns.latest && !patterns.latest.text && patterns.status === "ready" && (
            <p className="sub">The newest hour is in a state that is still being learned, so there is no range to compare it with yet.</p>
          )}
          {note && <p className="sub">{note}</p>}
        </div>
      </div>
      <ul className="pattern-list">
        {patterns.states.map((s) => {
          const def = stateDef(map, s.state);
          return (
            <li key={s.state} className={s.ready ? "pattern is-ready" : "pattern"}>
              <span className="pattern-name">
                <span className="swatch" style={{ background: def.color }} />
                {s.label}
              </span>
              {s.ready && s.hr ? (
                <>
                  <span className="pattern-range">
                    <strong>
                      {s.hr.low} to {s.hr.high}
                    </strong>{" "}
                    bpm <small>median {s.hr.median}</small>
                    <RangeBar band={s.hr} min={min} max={max} color={def.color} />
                  </span>
                  <span className="pattern-range">
                    {s.rmssd ? (
                      <>
                        <strong>
                          {s.rmssd.low} to {s.rmssd.high}
                        </strong>{" "}
                        ms HRV <small>median {s.rmssd.median}</small>
                      </>
                    ) : (
                      <small>No HRV recorded</small>
                    )}
                  </span>
                  <span className="pattern-hours">from {s.hours} hours</span>
                </>
              ) : (
                <span className="pattern-collecting">
                  Still collecting: {s.hours} of {s.need} hours
                  <span className="collect-bar">
                    <span style={{ width: `${Math.round(Math.min(1, s.hours / s.need) * 100)}%` }} />
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="footnote">
        {method.labels} {method.range} {method.by_construction}
      </p>
      <details className="howto">
        <summary>How steady these ranges are</summary>
        {method.needs && <p>Needs: {method.needs}</p>}
        <p>{method.check}</p>
        {check && (
          <p>
            On the sample, {check.holdout_inside} of {check.holdout_hours} held-out hours ({Math.round(check.holdout_share * 100)}%) fell inside the range learned
            without them. A middle-{Math.round(check.expected_share * 100)}% range would hold {Math.round(check.expected_share * 100)}% by construction, so the
            ranges shift a little from day to day. This is a measure of consistency, not of being right.
          </p>
        )}
      </details>
    </section>
  );
}
