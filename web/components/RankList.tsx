import Link from "next/link";
import type { MapData, NowPerson, Person } from "@/lib/types";
import { dotText, personLabel, stateDef } from "@/lib/states";

interface Props {
  map: MapData;
  people: Person[];
  now: NowPerson[];
}

export default function RankList({ map, people, now }: Props) {
  // Ties, including a day with no Fatigued hours at all, go by how loaded the current state is.
  const load: Record<string, number> = { fatigued: 0, recovering: 1, active: 2, rested: 3, asleep: 4 };
  const ranked = [...now].sort(
    (a, b) => b.hours_fatigued_today - a.hours_fatigued_today || (load[a.state] ?? 5) - (load[b.state] ?? 5) || a.alias.localeCompare(b.alias),
  );
  const max = Math.max(1, ...ranked.map((p) => p.hours_fatigued_today));
  return (
    <ol className="rank">
      {ranked.map((p) => {
        const s = stateDef(map, p.state);
        return (
          <li key={p.alias}>
            <Link href={`/person/${encodeURIComponent(p.alias)}`} className="rank-row">
              <span className="avatar">{dotText(p.alias)}</span>
              <span className="rank-main">
                <span className="rank-name">
                  {personLabel(people, p.alias, p.label)}
                  {p.live && <span className="badge badge-live">Live</span>}
                </span>
                <span className="rank-state">
                  <span className="swatch" style={{ background: s.color }} />
                  {s.label}
                  {!p.live && (p.reading_age_minutes ?? 0) >= 90 ? `, last reading ${Math.round((p.reading_age_minutes ?? 0) / 60)} h earlier` : " now"}
                </span>
                <span className="rank-bar" aria-hidden="true">
                  <span style={{ width: `${(p.hours_fatigued_today / max) * 100}%` }} />
                </span>
              </span>
              <span className="rank-hours">
                <strong>{p.hours_fatigued_today}</strong> h
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
