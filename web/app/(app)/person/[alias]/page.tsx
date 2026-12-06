"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import BodySignals from "@/components/BodySignals";
import { healthCards } from "@/components/healthCards";
import PatternsPanel from "@/components/PatternsPanel";
import PersonView from "@/components/PersonView";
import { Loading } from "@/components/Shell";
import { useAccount } from "@/lib/account";
import { useData } from "@/lib/data";
import { useDismissals } from "@/lib/dismissStore";
import { useLive } from "@/lib/live";
import { useMode } from "@/lib/modeStore";
import { nicknameId, teamIdOf } from "@/lib/nicknames";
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
  const dismissals = useDismissals();
  // Opened from a team the viewer owns ("?team=<key>"): their own name for this sample member is shown.
  // The name lives in their account only, so the public page keeps "Participant A".
  const { account } = useAccount();
  const [teamKey, setTeamKey] = useState<string | null>(null);
  useEffect(() => setTeamKey(new URLSearchParams(window.location.search).get("team")), []);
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
  const label = personLabel(data.people, alias, current?.label);
  const team = teamKey ? account?.teams?.find((t) => t.key === teamKey) : undefined;
  const nickId = team ? nicknameId("sample", alias, teamIdOf(team.key) ?? "") : null;
  const mine = (nickId && account?.nicknames?.[nickId]) || null;
  const name = mine ?? label;
  // Health cards are a personal view: Team mode leaves them out, like the calendar.
  const own = mode !== "team" ? signals?.people[alias] : undefined;
  return (
    <PersonView
      map={data.map}
      mode="member"
      checkAlias={person ? alias : undefined}
      name={name}
      dot={dotText(alias)}
      eyebrow={team ? `${mine ? `${label} · ` : ""}Sample participant · ${team.name}` : `${name} · Sample team`}
      rows={rows}
      usual={usual}
      circadian={person?.circadian}
      hrModerate={person?.hr_moderate}
      group={Object.values(data.timeline)}
      current={current}
      asOfDay={dayOf(data.now.as_of)}
      scaledBy={person?.scaled_by}
      calendar={mode !== "team"}
      cards={
        signals && own
          ? healthCards({
              data: signals,
              signals: own.signals,
              who: alias,
              dismissals,
              patterns: own.patterns,
              body: <BodySignals data={signals} signals={own.signals} who={alias} note={`These cards are written to the wearer, so "you" here means ${name}.`} />,
              ranges: <PatternsPanel map={data.map} patterns={own.patterns} data={signals} me={false} name={name} note={`Written to the wearer, so "your" here means ${name}.`} />,
            }).map((c) => (c.id === "patterns" ? { ...c, title: "Own ranges" } : c))
          : undefined
      }
      action={
        <Link href={team ? `/teams/${team.key}` : "/team"} className="btn">
          Back to team
        </Link>
      }
    />
  );
}
