import type { HourProfile, HourWindow } from "@/lib/insights";
import { stateDef } from "@/lib/states";
import { hourLabel } from "@/lib/time";
import type { MapData } from "@/lib/types";

// Bottom to top. Strained states sit on the baseline so their heights can be compared.
const ORDER = ["fatigued", "recovering", "active", "rested", "asleep"];

interface Props {
  map: MapData;
  profile: HourProfile[];
  /** Hours to mark, usually the most strained window. */
  highlight?: HourWindow | null;
}

/** 24 columns, one per hour of the day, each split by the share of recorded days in each state. */
export default function HourProfileChart({ map, profile, highlight }: Props) {
  const inWindow = (h: number) => {
    if (!highlight) return false;
    const len = (highlight.end - highlight.start + 24) % 24 || 24;
    return (h - highlight.start + 24) % 24 < len;
  };
  const extra = profile.flatMap((p) => Object.keys(p.counts)).filter((k) => !ORDER.includes(k));
  const keys = [...ORDER, ...new Set(extra)];
  return (
    <div className="profile" role="img" aria-label="Share of recorded days in each state, for each hour of the day">
      <div className="profile-cols">
        {profile.map((p) => (
          <div key={p.hour} className={`profile-col${inWindow(p.hour) ? " is-marked" : ""}${p.total === 0 ? " is-empty" : ""}`}>
            {keys.map((k) => {
              const n = p.counts[k] ?? 0;
              if (!n) return null;
              const s = stateDef(map, k);
              return (
                <span
                  key={k}
                  className="profile-seg"
                  style={{ flexGrow: n, background: s.color }}
                  title={`${hourLabel(p.hour)}: ${s.label} on ${n} of ${p.total} recorded ${p.total === 1 ? "day" : "days"}`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="profile-cols profile-axis" aria-hidden="true">
        {profile.map((p) => (
          <span key={p.hour} className={inWindow(p.hour) ? "is-marked" : undefined}>
            {p.hour % 3 === 0 ? hourLabel(p.hour, true) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
