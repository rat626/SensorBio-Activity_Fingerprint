"use client";

import Link from "next/link";
import { Loading } from "@/components/Shell";
import { useData } from "@/lib/data";
import { dotText, stateDef } from "@/lib/states";

export default function PeoplePage() {
  const { data, error } = useData();
  if (!data) return <Loading error={error} />;
  const { map, people, now } = data;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Sample team · {people.length} people</p>
          <h1>People</h1>
          <p className="sub">Pick someone to see their day, their usual pattern and their fingerprint on the map. Everyone is shown under an alias.</p>
        </div>
      </header>
    <section className="panel">
      <ul className="people-grid">
        {people.map((p) => {
          const n = now.people.find((x) => x.alias === p.alias);
          const s = stateDef(map, n?.state);
          return (
            <li key={p.alias}>
              <Link href={`/person/${encodeURIComponent(p.alias)}`} className="person-card">
                <span className="avatar">{dotText(p.alias)}</span>
                <span>
                  <span className="rank-name">{p.label}</span>
                  <span className="rank-state">
                    <span className="swatch" style={{ background: s.color }} />
                    {s.label}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
    </div>
  );
}
