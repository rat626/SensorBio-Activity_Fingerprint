"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import PersonView from "@/components/PersonView";
import { Loading } from "@/components/Shell";
import { AUTH_ENABLED, REPLAY_FOLLOW } from "@/lib/config";
import { useData } from "@/lib/data";
import { dotText, usualStates } from "@/lib/states";
import { dayOf } from "@/lib/time";

const KEY = "fatigue-map.sample-person";

/**
 * The personal map: one person's states, with no team around it. Until a band is linked
 * it shows one of the sample participants so the page can be explored.
 */
export default function MePage() {
  const { data, error } = useData();
  const [choice, setChoice] = useState<string | null>(null);
  useEffect(() => {
    try {
      setChoice(window.localStorage.getItem(KEY));
    } catch {
      /* private mode: keep the default */
    }
  }, []);
  const pick = (alias: string) => {
    setChoice(alias);
    try {
      window.localStorage.setItem(KEY, alias);
    } catch {
      /* not saved, still applies to this visit */
    }
  };

  const alias = useMemo(() => {
    if (!data) return null;
    const known = (a: string | null) => !!a && data.people.some((p) => p.alias === a);
    return known(choice) ? choice : known(REPLAY_FOLLOW) ? REPLAY_FOLLOW : (data.people[0]?.alias ?? null);
  }, [data, choice]);
  const rows = useMemo(() => (data && alias ? (data.timeline[alias] ?? []) : []), [data, alias]);
  const person = data?.people.find((p) => p.alias === alias);
  const usual = useMemo(() => usualStates(person, rows), [person, rows]);

  if (!data) return <Loading error={error} />;
  if (!alias || !person) return <div className="notice">There is no sample data to show yet.</div>;
  const current = data.now.people.find((p) => p.alias === alias);

  return (
    <PersonView
      key={alias}
      map={data.map}
      mode="me"
      name="You"
      dot={dotText(alias)}
      eyebrow="My map · right now"
      rows={rows}
      usual={usual}
      current={current}
      asOfDay={dayOf(data.now.as_of)}
      scaledBy={person.scaled_by}
      banner={
        <div className="sample-banner" role="note">
          <div>
            <strong>You are looking at a sample.</strong> This is {person.label}&apos;s real week from the sample team, shown the way your own map
            would look. No team, no leaderboard: just one body through the day.
          </div>
          <div className="sample-actions">
            <label>
              Sample person
              <select value={alias} onChange={(e) => pick(e.target.value)}>
                {data.people.map((p) => (
                  <option key={p.alias} value={p.alias}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {AUTH_ENABLED && (
              <Link href="/account" className="btn btn-primary btn-small">
                Link my Sensor Bio band
              </Link>
            )}
          </div>
        </div>
      }
    />
  );
}
