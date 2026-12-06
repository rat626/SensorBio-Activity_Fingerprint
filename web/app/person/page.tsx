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
    <section className="panel">
      <h1>Person</h1>
      <p className="sub">Pick a participant to see their day. Participants are shown under aliases.</p>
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
  );
}
