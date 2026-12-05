import Link from "next/link";
import type { MapData, NowPerson, Person } from "@/lib/types";
import { stateDef } from "@/lib/states";

interface Props {
  map: MapData;
  people: Person[];
  now: NowPerson[];
}

export default function RankList({ map, people, now }: Props) {
  const label = (alias: string) => people.find((p) => p.alias === alias)?.label ?? `Participant ${alias}`;
  const ranked = [...now].sort((a, b) => b.hours_fatigued_today - a.hours_fatigued_today || a.alias.localeCompare(b.alias));
  const max = Math.max(1, ...ranked.map((p) => p.hours_fatigued_today));
  return (
    <ol className="rank">
      {ranked.map((p) => {
        const s = stateDef(map, p.state);
        return (
          <li key={p.alias}>
            <Link href={`/person/${encodeURIComponent(p.alias)}`} className="rank-row">
              <span className="avatar">{p.alias}</span>
              <span className="rank-main">
                <span className="rank-name">
                  {label(p.alias)}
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
