import StateFlowDiagram from "@/components/StateFlowDiagram";
import { FLOW_STATES, MIN_OWN_WAKING_HOURS, moves, outlook, stateFlow, stayShare } from "@/lib/flow";
import { windowLabel, type HourWindow } from "@/lib/insights";
import { stateDef } from "@/lib/states";
import { hourLabel } from "@/lib/time";
import type { MapData, StateKey, TimelineRow } from "@/lib/types";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const times = (n: number) => (n === 1 ? "1 time" : `${n} times`);

interface Props {
  map: MapData;
  me: boolean;
  name: string;
  rows: TimelineRow[];
  /** Everyone's rows, one list per person, for the fallback when one person has too little data. */
  group: TimelineRow[][];
  /** What the fallback is called, for example "the sample team". */
  groupName: string;
  usual: (StateKey | null)[];
  current: StateKey;
  /** Hour of day of the newest reading. */
  hour: number;
  days: number;
  strained: HourWindow | null;
}

/** The personal state flow: what usually comes next, how the states feed each other, and the usual day. */
export default function FlowSection({ map, me, name, rows, group, groupName, usual, current, hour, days, strained }: Props) {
  const flow = stateFlow(rows);
  const all = moves(flow);
  const label = (k: string | null | undefined) => stateDef(map, k).label;
  const who = me ? "you" : name;
  const Who = me ? "You" : name;
  const were = me ? "you were" : "they were";
  const tooShort = flow.waking < MIN_OWN_WAKING_HOURS;

  const next = outlook(rows, group, current);
  const ownBasis = next.basis === "own";
  const basisLine = ownBasis
    ? `Counted from ${flow.waking} waking hours of ${me ? "your" : `${name}'s`} own data over ${days} ${days === 1 ? "day" : "days"}.`
    : next.reason === "few_hours"
      ? `${Who} ${me ? "have" : "has"} only ${flow.waking} waking hours recorded, so this is the pattern of ${groupName} (${next.wakingHours} waking hours).`
      : `${Who} ${me ? "have" : "has"} rarely been ${label(current)} so far, so this is the pattern of ${groupName} (${next.wakingHours} waking hours).`;

  // One sentence: where the hours go, the most common move, and the most tired time of day.
  const wakingStates = FLOW_STATES.filter((k) => k !== "asleep").map((k) => ({ k, h: flow.hours[k] ?? 0 })).sort((a, b) => b.h - a.h);
  const topState = wakingStates[0];
  const topMove = all.find((m) => m.from !== "asleep" && m.to !== "asleep");
  const summary = [
    topState && topState.h > 0 && flow.waking > 0 ? `${Who} spent ${pct(topState.h / flow.waking)} of recorded waking hours ${label(topState.k)}.` : null,
    topMove ? `After ${/^[AEIOU]/.test(label(topMove.from)) ? "an" : "a"} ${label(topMove.from)} hour, the next hour was ${label(topMove.to)} ${pct(topMove.share)} of the time.` : null,
    strained ? `${Who} ${me ? "are" : "is"} most often Recovering or Fatigued from ${windowLabel(strained)}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section className="panel flow-panel">
      <div className="panel-head">
        <div>
          <h2>{me ? "Your" : `${name}'s`} pattern in detail</h2>
          <p className="lead">{summary || `Not enough recorded hours yet to show a pattern for ${who}.`}</p>
        </div>
      </div>

      <h3 className="flow-h">What usually comes next</h3>
      <p className="sub">
        {Who} {me ? "are" : "is"} <strong>{label(current)}</strong> now. In past hours like this one, this is where {who} {me ? "were" : "was"} afterwards.
      </p>
      <div className="next-cards">
        {next.steps.map((s) => {
          const at = (hour + s.lag) % 24;
          const def = s.state ? stateDef(map, s.state) : null;
          return (
            <div key={s.lag} className="next-card">
              <span className="next-when">
                In {s.lag} {s.lag === 1 ? "hour" : "hours"} · {hourLabel(at)}
              </span>
              {def ? (
                <>
                  <span className="next-state">
                    <span className="swatch swatch-lg" style={{ background: def.color }} />
                    {def.label}
                    <span className="next-pct">{pct(s.share)}</span>
                  </span>
                  <span className="next-note">
                    {s.count} of {times(s.n)} after {label(current)}
                  </span>
                </>
              ) : (
                <span className="next-note">No past hours to count yet</span>
              )}
              {usual[at] && (
                <span className="next-note">
                  Usual state at {hourLabel(at, true)}: {label(usual[at])}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <p className="footnote">
        {basisLine} This is a pattern in past hours, not a prediction of what will happen.
      </p>

      <details className="howto flow-detail">
        <summary>See the detail: how the states feed each other</summary>
      <p className="sub">
        A circle is a state, sized by the share of recorded hours {who} spent there. An arrow shows how often the next hour was the other state: thicker means more
        often, and the percentage is the share of hours in the first state that went that way. Gaps where the band was off are not counted.
        {tooShort ? ` With only ${flow.waking} waking hours, treat this as a first sketch.` : ""}
      </p>
      <div className="flow-grid">
        <StateFlowDiagram
          map={map}
          flow={flow}
          label={`State flow for ${who}: ${all
            .slice(0, 5)
            .map((m) => `${label(m.from)} to ${label(m.to)} ${pct(m.share)}`)
            .join(", ")}`}
        />
        <div className="flow-side">
          <h4>Most common moves</h4>
          {all.length === 0 ? (
            <p className="sub">No hour-to-hour moves recorded yet.</p>
          ) : (
            <ol className="flow-moves">
              {all.slice(0, 5).map((m) => (
                <li key={`${m.from}-${m.to}`}>
                  <span className="flow-move">
                    <span className="swatch" style={{ background: stateDef(map, m.from).color }} />
                    {label(m.from)}
                    <span className="flow-to" aria-hidden="true">
                      →
                    </span>
                    <span className="sr-only">to</span>
                    <span className="swatch" style={{ background: stateDef(map, m.to).color }} />
                    {label(m.to)}
                  </span>
                  <span className="flow-count">
                    {pct(m.share)} · {times(m.count)}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <h4>Hours in each state</h4>
          <ul className="flow-stays">
            {FLOW_STATES.filter((k) => (flow.hours[k] ?? 0) > 0).map((k) => {
              const stay = stayShare(flow, k);
              return (
                <li key={k}>
                  <span className="flow-move">
                    <span className="swatch" style={{ background: stateDef(map, k).color }} />
                    {label(k)}
                  </span>
                  <span className="flow-count">
                    {flow.hours[k]} h{stay != null ? ` · ${pct(stay)} stay another hour` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      </details>

      <h3 className="flow-h">{me ? "Your" : `${name}'s`} usual day</h3>
      <p className="sub">The state {were} most often in at each hour of the day. Empty hours have no readings yet.</p>
      <div className="usual-day" role="img" aria-label={`Usual state for each hour of the day for ${who}`}>
        <span className="board-cells board-axis">
          {usual.map((_, h) => (
            <span key={h}>{h % 3 === 0 ? hourLabel(h, true) : ""}</span>
          ))}
        </span>
        <span className="board-cells">
          {usual.map((s, h) => (
            <span
              key={h}
              className={`board-cell${s ? "" : " is-empty"}`}
              style={s ? { background: stateDef(map, s).color } : undefined}
              title={`${hourLabel(h)}: ${s ? `usually ${label(s)}` : "no readings"}`}
            />
          ))}
        </span>
      </div>
    </section>
  );
}
