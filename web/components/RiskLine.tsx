import { FATIGUE_RISK_THRESHOLD, riskParts, riskSentence } from "@/lib/circadian";
import { hourLabel } from "@/lib/time";
import type { TimelineRow } from "@/lib/types";

/**
 * Fatigue risk over one day, lined up under the hour strip. Risk is the engine's number:
 * sleep pressure plus the body-clock term. The dashed line is 1.0, where the engine flags
 * an hour. Shown only when the engine has written the number.
 */
export default function RiskLine({ rows }: { rows: (TimelineRow | undefined)[] }) {
  const parts = rows.map((r) => riskParts(r));
  if (!parts.some(Boolean)) return null;
  const top = Math.max(1.4, ...parts.map((p) => (p ? p.risk * 1.12 : 0)));
  const y = (v: number) => 100 - (Math.max(0, v) / top) * 100;
  // One path per run of hours with a value, so sleep leaves a gap.
  const runs: string[] = [];
  let cur = "";
  parts.forEach((p, h) => {
    if (!p) {
      if (cur) runs.push(cur);
      cur = "";
      return;
    }
    cur += `${cur ? " L" : "M"}${(((h + 0.5) / 24) * 100).toFixed(2)},${y(p.risk).toFixed(2)}`;
  });
  if (cur) runs.push(cur);

  return (
    <div className="risk">
      <div className="strip-caption strip-caption-thin">Fatigue risk: sleep pressure plus body clock. Above the dashed line (1.0) is flagged.</div>
      <div className="risk-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="risk-svg" aria-hidden="true">
          <line x1={0} x2={100} y1={y(FATIGUE_RISK_THRESHOLD)} y2={y(FATIGUE_RISK_THRESHOLD)} className="risk-limit" vectorEffect="non-scaling-stroke" />
          {runs.map((d, i) => (
            <path key={i} d={d} className="risk-path" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <div className="strip-row risk-cells" role="group" aria-label="Fatigue risk for each hour of the day">
          {parts.map((p, h) => (
            <span
              key={h}
              className={`risk-cell${p && p.risk > FATIGUE_RISK_THRESHOLD ? " is-over" : ""}`}
              title={p ? `${hourLabel(h)}: ${riskSentence(p)}` : `${hourLabel(h)}: no value (asleep or no reading)`}
            >
              {p && <span className="risk-dot" style={{ top: `${y(p.risk)}%` }} />}
            </span>
          ))}
        </div>
        <span className="risk-limit-text" style={{ top: `${y(FATIGUE_RISK_THRESHOLD)}%` }}>
          1.0
        </span>
      </div>
    </div>
  );
}
