"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import BodySignals from "@/components/BodySignals";
import PatternsPanel from "@/components/PatternsPanel";
import PersonView from "@/components/PersonView";
import { Loading } from "@/components/Shell";
import { useData } from "@/lib/data";
import { useLive } from "@/lib/live";
import { useMode } from "@/lib/modeStore";
import { useSignals } from "@/lib/signals";
import { dotText, personLabel, usualStates } from "@/lib/states";
import { dayOf } from "@/lib/time";

export default function PersonPage() {
  const params = useParams<{ alias: string }>();
  const alias = decodeURIComponent(params.alias);
  const { data, error } = useData();
  const live = useLive(data?.now ?? null);
  // Team mode is about the people you look after, so a member's page leaves the personal calendar out.
  const { mode } = useMode();
  const signals = useSignals();
  const rows = useMemo(() => data?.timeline[alias] ?? [], [data, alias]);
  const person = data?.people.find((p) => p.alias === alias);
  const usual = useMemo(() => usualStates(person, rows), [person, rows]);

  if (!data) return <Loading error={error} />;
  const current = live.people.find((p) => p.alias === alias);
  if (!person && rows.length === 0 && !current) {
    return (
      <section className="panel">
        <h1>Person</h1>
        <p className="sub">
          There is no participant with the alias {alias}.{" "}
          <Link href="/person" className="link">
            See everyone
          </Link>
          .
        </p>
      </section>
    );
  }
  const name = personLabel(data.people, alias, current?.label);
  // Health cards are a personal view: Team mode leaves them out, like the calendar.
  const own = mode !== "team" ? signals?.people[alias] : undefined;
  return (
    <PersonView
      map={data.map}
      mode="member"
      name={name}
      dot={dotText(alias)}
      eyebrow={`${name} · Sample team`}
      rows={rows}
      usual={usual}
      circadian={person?.circadian}
      hrModerate={person?.hr_moderate}
      group={Object.values(data.timeline)}
      current={current}
      asOfDay={dayOf(data.now.as_of)}
      scaledBy={person?.scaled_by}
      calendar={mode !== "team"}
      health={
        signals && own ? (
          <>
            <BodySignals data={signals} signals={own.signals} who={alias} note={`These cards are written to the wearer, so "you" here means ${name}.`} />
            <PatternsPanel map={data.map} patterns={own.patterns} data={signals} me={false} name={name} note={`Written to the wearer, so "your" here means ${name}.`} />
          </>
        ) : undefined
      }
      action={
        <Link href="/team" className="btn">
          Back to team
        </Link>
      }
    />
  );
}
