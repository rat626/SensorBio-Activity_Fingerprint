import { clockTime, curveAt, hoursIntoBodyDay } from "@/lib/circadian";
import type { Circadian, TimelineRow } from "@/lib/types";

const W = 720;
const H = 250;
const M = { l: 46, r: 18, t: 30, b: 30 };

interface Props {
  me: boolean;
  name: string;
  fit: Circadian;
  /** The day shown: 24 slots, one per clock hour. */
  rows: (TimelineRow | undefined)[];
  dayName: string;
  /** Clock hour of the newest reading, when the day shown is the newest one. */
  nowHour: number | null;
}

/**
 * The teammate's circadian fit made visible: the fitted daily heart-rate curve, the day's
 * measured heart rate as dots, the heart-rate low, and where the person is on the curve now.
 */
export default function CircadianCard({ me, name, fit, rows, dayName, nowHour }: Props) {
  const Your = me ? "Your" : `${name}'s`;
  const dots = rows.flatMap((r, h) => (r?.hr != null ? [{ h, hr: r.hr, asleep: r.state === "asleep" }] : []));
  const curve = Array.from({ length: 97 }, (_, i) => ({ t: i / 4, v: curveAt(fit, i / 4) }));
  // Scale to the curve, not to workout spikes, so the daily wave is easy to see.
  const cv = curve.map((p) => p.v);
  const lo = Math.floor((Math.min(...cv, ...dots.map((d) => d.hr)) - 6) / 5) * 5;
  const hi = Math.ceil((Math.max(...cv) + 22) / 5) * 5;
  const x = (t: number) => M.l + (t / 24) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * (H - M.t - M.b);
  const step = hi - lo > 60 ? 20 : 10;
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const phi = ((fit.phi % 24) + 24) % 24;
  const into = nowHour != null ? hoursIntoBodyDay(fit, nowHour + 0.5) : null;
  const lowOnRight = phi > 18;

  return (
    <section className="panel circ-panel">
      <div className="panel-head">
        <div>
          <h2>{Your} body clock</h2>
          <p className="lead">
            {Your} heart rate bottoms out around {clockTime(phi)}.
            {into != null ? ` ${me ? "You are" : `${name} is`} about ${Math.round(into)} h into ${me ? "your" : "their"} body's day.` : ""}
          </p>
          <p className="sub">The line is {me ? "your" : "their"} daily heart-rate wave. Dots are each hour of {dayName}.</p>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="circ-svg" role="img" aria-label={`Fitted daily heart rate curve with its low at ${clockTime(phi)}, and measured heart rate for ${dayName}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="circ-grid" />
            <text x={M.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="circ-tick">
              {v}
            </text>
          </g>
        ))}
        {[0, 6, 12, 18, 24].map((t) => (
          <text key={t} x={x(t)} y={H - 8} textAnchor={t === 0 ? "start" : t === 24 ? "end" : "middle"} className="circ-tick">
            {t === 0 || t === 24 ? "12 AM" : t === 12 ? "12 PM" : `${t % 12} ${t < 12 ? "AM" : "PM"}`}
          </text>
        ))}
        <text x={M.l} y={12} className="circ-tick">
          bpm
        </text>
        {nowHour != null && (
          <g>
            <line x1={x(nowHour + 0.5)} x2={x(nowHour + 0.5)} y1={M.t - 4} y2={H - M.b} className="circ-now" />
            <text x={x(nowHour + 0.5)} y={M.t - 9} textAnchor="middle" className="circ-now-text">
              now
            </text>
          </g>
        )}
        <path d={`${curve.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} L${x(24)},${H - M.b} L${x(0)},${H - M.b} Z`} className="circ-area" />
        <path d={curve.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")} className="circ-curve" />
        {dots.map((d) => (
          <circle key={d.h} cx={x(d.h + 0.5)} cy={y(Math.min(d.hr, hi))} r={3.6} className={`circ-dot${d.asleep ? " is-asleep" : ""}${d.hr > hi ? " is-clipped" : ""}`}>
            <title>{`${d.h % 12 === 0 ? 12 : d.h % 12} ${d.h < 12 ? "AM" : "PM"}: ${Math.round(d.hr)} bpm${d.asleep ? ", asleep" : ""}`}</title>
          </circle>
        ))}
        <g>
          <circle cx={x(phi)} cy={y(curveAt(fit, phi))} r={6} className="circ-low" />
          <text x={x(phi) + (lowOnRight ? -10 : 10)} y={y(curveAt(fit, phi)) + 16} textAnchor={lowOnRight ? "end" : "start"} className="circ-low-text">
            HR low · {clockTime(phi)}
          </text>
        </g>
      </svg>
      <ul className="legend circ-legend">
        <li>
          <span className="circ-key circ-key-line" /> Daily wave
        </li>
        <li>
          <span className="circ-key circ-key-dot" /> Awake
        </li>
        <li>
          <span className="circ-key circ-key-dot is-asleep" /> Asleep
        </li>
      </ul>
      <p className="footnote">
        {fit.source === "group" ? `${me ? "You do" : `${name} does`} not have enough data for a fit yet, so this is the group's estimate. ` : ""}
        The heart-rate low is a stand-in for the body clock. The laboratory marker is core body temperature, which a wrist band does not measure, and a
        single smooth wave leaves out the after-lunch dip.
      </p>
    </section>
  );
}
