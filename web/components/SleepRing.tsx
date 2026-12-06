/**
 * Predicted sleepiness as a ring, the way health apps show a headline score: the arc fills
 * from 1 to 9 on the Karolinska Sleepiness Scale; 7 or more (severe sleepiness) turns it red.
 */
export default function SleepRing({ kss, note }: { kss: number; note?: string }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const share = Math.min(1, Math.max(0, (kss - 1) / 8));
  const severe = kss >= 7;
  const text = (severe ? kss : Math.floor(kss * 10) / 10).toFixed(1);
  return (
    <div className={severe ? "sleep-ring is-severe" : "sleep-ring"} title={note}>
      <svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
        <circle cx="42" cy="42" r={r} fill="none" stroke="#e8e8ed" strokeWidth="9" />
        <circle cx="42" cy="42" r={r} fill="none" strokeWidth="9" strokeLinecap="round" className="sleep-ring-arc" strokeDasharray={`${c * share} ${c}`} transform="rotate(-90 42 42)" />
        <text x="42" y="47" textAnchor="middle" className="sleep-ring-num">
          {text}
        </text>
      </svg>
      <div className="sleep-ring-label">
        <strong>Predicted sleepiness</strong>
        <span>{text} of 9{severe ? ", severe" : ""}</span>
      </div>
    </div>
  );
}
