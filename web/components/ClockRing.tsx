import { RING, ringArc, ringPoint } from "@/lib/ring";

export interface RingPhase {
  label: string;
  color: string;
  from: number;
  to: number;
}
export interface RingEvent {
  label: string;
  /** Clock hours. */
  start: number;
  dur: number;
  flagged: boolean;
  note: string;
}
export interface RingDot {
  id: string;
  low: number;
  /** The person this ring is about. */
  self?: boolean;
}

interface Props {
  title: string;
  phases: RingPhase[];
  sleep?: { from: number; to: number } | null;
  events?: RingEvent[];
  dots?: RingDot[];
  center?: { big: string; small: string[] } | null;
  now?: { hour: number; label: string } | null;
}

const { size, c, rPhase, wPhase, rSleep, rDots, rEvent, rTick } = RING;
const TICKS = Array.from({ length: 24 }, (_, h) => h);
const LABELS: [number, string][] = [
  [0, "12 AM"],
  [6, "6 AM"],
  [12, "12 PM"],
  [18, "6 PM"],
];

/**
 * A 24-hour clock ring: midnight at the top, clockwise. The band is the usual state at each
 * hour, the inner line is usual sleep, marks on the edge are calendar events, dots are the
 * hour of each person's heart-rate low and the hand is the time now. After the ring in
 * Tarun's Circadian-Fingerprint project.
 */
export default function ClockRing({ title, phases, sleep, events = [], dots = [], center, now }: Props) {
  return (
    <svg className="clock-ring" viewBox={`-34 -18 ${size + 68} ${size + 36}`} role="img" aria-label={title}>
      <circle cx={c} cy={c} r={rPhase} fill="none" stroke="#eceae3" strokeWidth={wPhase} />
      {phases.map((p, i) => (
        <path key={i} d={ringArc(p.from, p.to, rPhase)} fill="none" stroke={p.color} strokeWidth={wPhase}>
          <title>{p.label}</title>
        </path>
      ))}
      {sleep && (
        <path className="ring-sleep" d={ringArc(sleep.from, sleep.to, rSleep)} fill="none" strokeWidth={5} strokeLinecap="round">
          <title>Usual sleep</title>
        </path>
      )}
      {TICKS.map((h) => {
        const major = h % 6 === 0;
        const [x1, y1] = ringPoint(h, rTick - (major ? 7 : 4));
        const [x2, y2] = ringPoint(h, rTick);
        return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} className={major ? "ring-tick is-major" : "ring-tick"} />;
      })}
      {LABELS.map(([h, text]) => {
        const side = h === 6 || h === 18;
        const [x, y] = ringPoint(h, rTick + (side ? 6 : 12));
        return (
          <text key={h} x={x} y={y} className="ring-hour" textAnchor={h === 6 ? "start" : h === 18 ? "end" : "middle"} dominantBaseline="middle">
            {text}
          </text>
        );
      })}
      {events.map((e, i) => (
        <path key={i} d={ringArc(e.start, e.start + Math.max(e.dur, 0.3), rEvent)} fill="none" strokeWidth={8} strokeLinecap="round" className={e.flagged ? "ring-event is-flagged" : "ring-event"}>
          <title>{`${e.label}: ${e.note}`}</title>
        </path>
      ))}
      {dots
        .filter((d) => !d.self)
        .map((d) => {
          const [x, y] = ringPoint(d.low, rDots);
          return (
            <circle key={d.id} cx={x} cy={y} r={5.5} className="ring-dot">
              <title>{`${d.id}: heart rate lowest here`}</title>
            </circle>
          );
        })}
      {dots
        .filter((d) => d.self)
        .map((d) => {
          const [x, y] = ringPoint(d.low, rDots);
          return (
            <circle key={d.id} cx={x} cy={y} r={8} className="ring-dot is-self">
              <title>{`${d.id}: heart rate lowest here`}</title>
            </circle>
          );
        })}
      {now &&
        (() => {
          const [x1, y1] = ringPoint(now.hour, 62);
          const [x2, y2] = ringPoint(now.hour, rPhase + wPhase / 2 + 2);
          return (
            <g className="ring-now">
              <line x1={x1} y1={y1} x2={x2} y2={y2} />
              <circle cx={x2} cy={y2} r={6} />
              <title>{now.label}</title>
            </g>
          );
        })()}
      {center && (
        <g className="ring-center">
          <text x={c} y={c - 6} textAnchor="middle" className="ring-big">
            {center.big}
          </text>
          {center.small.map((line, i) => (
            <text key={i} x={c} y={c + 14 + i * 15} textAnchor="middle" className="ring-small">
              {line}
            </text>
          ))}
        </g>
      )}
    </svg>
  );
}
