import { KSS_SEVERE } from "@/lib/alertness";
import { sleepiness, sleepinessSentence } from "@/lib/circadian";
import { hourLabel } from "@/lib/time";
import type { TimelineRow } from "@/lib/types";

/**
 * Predicted sleepiness over one day, lined up under the hour strip. The number is the
 * engine's: the three-process model of alertness run on the person's real sleep and wake
 * hours, on the Karolinska Sleepiness Scale (1 very alert to 9 very sleepy). The dashed line
 * is 7, severe sleepiness. Shown only when the engine has written the number.
 */
export default function RiskLine({ rows }: { rows: (TimelineRow | undefined)[] }) {
  const parts = rows.map((r) => sleepiness(r));
  if (!parts.some(Boolean)) return null;
  // The scale runs 1 to 9; a little room is left above and below the line.
  const y = (kss: number) => 96 - ((Math.min(9, Math.max(1, kss)) - 1) / 8) * 92;
  // One path per run of hours with a value, so sleep leaves a gap.
  const runs: string[] = [];
  let cur = "";
  parts.forEach((p, h) => {
    if (!p) {
      if (cur) runs.push(cur);
      cur = "";
      return;
    }
    cur += `${cur ? " L" : "M"}${(((h + 0.5) / 24) * 100).toFixed(2)},${y(p.kss).toFixed(2)}`;
  });
  if (cur) runs.push(cur);

  return (
    <div className="risk">
      <div className="strip-caption strip-caption-thin">
        Predicted sleepiness, 1 (very alert) to 9 (very sleepy), from the three-process model of alertness. At or above the dashed line (7) is severe sleepiness.
      </div>
      <div className="risk-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="risk-svg" aria-hidden="true">
          <line x1={0} x2={100} y1={y(KSS_SEVERE)} y2={y(KSS_SEVERE)} className="risk-limit" vectorEffect="non-scaling-stroke" />
          {runs.map((d, i) => (
            <path key={i} d={d} className="risk-path" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <div className="strip-row risk-cells" role="group" aria-label="Predicted sleepiness for each hour of the day">
          {parts.map((p, h) => (
            <span
              key={h}
              className={`risk-cell${p?.severe ? " is-over" : ""}`}
              title={p ? `${hourLabel(h)}: ${sleepinessSentence(p)}` : `${hourLabel(h)}: no value (asleep, not recorded, or before the first recorded sleep)`}
            >
              {p && <span className="risk-dot" style={{ top: `${y(p.kss)}%` }} />}
            </span>
          ))}
        </div>
        <span className="risk-limit-text" style={{ top: `${y(KSS_SEVERE)}%` }}>
          7
        </span>
      </div>
    </div>
  );
}
