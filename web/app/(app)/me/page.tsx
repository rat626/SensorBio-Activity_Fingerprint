"use client";

import { asleepFlag, possiblyAsleep } from "@/lib/asleepCheck";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import AgeField from "@/components/AgeField";
import BodySignals from "@/components/BodySignals";
import { healthCards } from "@/components/healthCards";
import SelfRating from "@/components/SelfRating";
import PatternsPanel from "@/components/PatternsPanel";
import PersonView from "@/components/PersonView";
import { Loading } from "@/components/Shell";
import { api, useAccount } from "@/lib/account";
import { applyAge, ASSUMED_AGE, LINE_PER_YEAR } from "@/lib/age";
import { useAge } from "@/lib/ageStore";
import { useDismissals } from "@/lib/dismissStore";
import { useMode } from "@/lib/modeStore";
import { PATTERN_MIN_HOURS, PATTERN_PERCENTILES, patternsFromRows, useSignals } from "@/lib/signals";
import { AUTH_ENABLED, REPLAY_FOLLOW } from "@/lib/config";
import { useData } from "@/lib/data";
import { dotText, usualStates } from "@/lib/states";
import { dayLabel, dayOf, hourLabel, hourOf } from "@/lib/time";
import type { TimelineRow } from "@/lib/types";

const KEY = "fatigue-map.sample-person";

/** What the new line did to the sample person's hours, in a sentence that names the hours. */
function changeText(changed: string[], leftActive: number): string {
  const when = changed.slice(0, 3).map((t) => `${dayLabel(dayOf(t))} at ${hourLabel(hourOf(t))}`);
  const more = changed.length - when.length;
  const moved =
    changed.length === 0
      ? "No hour on this page changes state."
      : `${changed.length} ${changed.length === 1 ? "hour moves" : "hours move"} to Active: ${when.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
  const left =
    leftActive === 0
      ? ""
      : ` ${leftActive} Active ${leftActive === 1 ? "hour sits" : "hours sit"} between the two lines and ${leftActive === 1 ? "stays" : "stay"} Active here, because re-labelling ${leftActive === 1 ? "it" : "them"} needs the sample to be rebuilt.`;
  return moved + left;
}

interface Mine {
  name: string;
  as_of: string;
  rows: TimelineRow[];
  reading_age_minutes: number | null;
  /** The age the server used for the Active heart-rate line, or null when 25 was assumed. */
  age?: number | null;
  hr_moderate?: number | null;
}

/**
 * The personal map: one person's states, with no team around it. A signed-in person with
 * a linked band sees their own readings. Everyone else sees one of the sample participants,
 * so the page can be explored.
 */
export default function MePage() {
  const { data, error } = useData();
  const { account } = useAccount();
  const { age } = useAge();
  const { mode } = useMode();
  const signals = useSignals();
  const dismissals = useDismissals();
  // In Personal mode nothing on this page speaks of a team.
  const groupName = mode === "personal" ? "the sample group" : undefined;
  const [choice, setChoice] = useState<string | null>(null);
  const [mine, setMine] = useState<{ status: "idle" | "loading" | "ready" | "error"; data?: Mine; message?: string }>({ status: "idle" });
  const [showSample, setShowSample] = useState(false);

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

  const linked = !!account?.signedIn && !!account.link;
  useEffect(() => {
    if (!linked) return;
    let alive = true;
    const load = () =>
      api<Mine>("/api/me/timeline").then(
        (d) => alive && setMine({ status: "ready", data: d }),
        (e: Error) => alive && setMine((m) => (m.status === "ready" ? m : { status: "error", message: e.message })),
      );
    setMine((m) => (m.status === "ready" ? m : { status: "loading" }));
    load();
    const id = setInterval(load, 180_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // The saved age is read on the server, so a new age means new rows.
  }, [linked, account?.age]);

  const alias = useMemo(() => {
    if (!data) return null;
    const known = (a: string | null) => !!a && data.people.some((p) => p.alias === a);
    return known(choice) ? choice : known(REPLAY_FOLLOW) ? REPLAY_FOLLOW : (data.people[0]?.alias ?? null);
  }, [data, choice]);
  const sampleRows = useMemo(() => (data && alias ? (data.timeline[alias] ?? []) : []), [data, alias]);
  const person = data?.people.find((p) => p.alias === alias);
  // The visitor's age applied to the sample person's hours, as a what-if: only the heart-rate
  // line for Active moves. Without an age the engine's rows are shown untouched.
  const aged = useMemo(
    () => (data && age !== null && person?.hr_moderate != null ? applyAge(sampleRows, data.map, person.hr_moderate, age) : null),
    [data, age, person, sampleRows],
  );
  const shownRows = aged?.rows ?? sampleRows;
  const sampleUsual = useMemo(() => usualStates(aged?.becameActive ? undefined : person, shownRows), [aged, person, shownRows]);
  const myRows = mine.data?.rows;
  const myUsual = useMemo(() => usualStates(undefined, myRows ?? []), [myRows]);
  // A linked band's own normal ranges, learned on this page from its own hours with the engine's settings.
  const myPatterns = useMemo(
    () => (myRows ? patternsFromRows(myRows, signals?.settings.pattern_min_hours ?? PATTERN_MIN_HOURS, signals?.settings.pattern_percentiles ?? PATTERN_PERCENTILES) : null),
    [myRows, signals],
  );

  if (!data || !account) return <Loading error={error} />;
  if (linked && mine.status === "loading") return <div className="notice">Reading your band…</div>;

  // Your own map, from your own band.
  if (linked && mine.status === "ready" && mine.data && mine.data.rows.length > 0 && !showSample) {
    const m = mine.data;
    const last = m.rows[m.rows.length - 1];
    const fresh = m.reading_age_minutes != null && m.reading_age_minutes <= 20;
    // The band reports a sleep only after it ends, so a fresh reading that looks like sleep is called possibly asleep.
    // Group numbers are used: the engine has no sleeping range for a linked band.
    const asleepSpec = signals?.possibly_asleep;
    const maybeAsleep = fresh && possiblyAsleep({ alias: "", t: last.t, hr: last.hr, steps: last.steps }, asleepSpec) && asleepSpec ? asleepFlag("", asleepSpec) : undefined;
    return (
      <PersonView
        key="mine"
        map={data.map}
        mode="me"
        name="You"
        dot={m.name.charAt(0).toUpperCase() || "Y"}
        eyebrow={`${m.name} · from your own band`}
        rows={m.rows}
        usual={myUsual}
        group={Object.values(data.timeline)}
        current={{ state: maybeAsleep ? "asleep" : last.state, live: fresh, reading_age_minutes: m.reading_age_minutes, possibly_asleep: maybeAsleep, measured_state: maybeAsleep ? last.state : undefined }}
        asOfDay={dayOf(m.as_of)}
        scaledBy="group"
        sample={false}
        hrModerate={m.hr_moderate}
        ageNote={
          m.age != null
            ? `Worked out with your age of ${m.age} and the sample group's resting heart rate, taken from sleep.`
            : "Assumed, not measured: age 25, and the sample group's resting heart rate, taken from sleep."
        }
        groupName={groupName}
        settingsCards={[
          {
            id: "age",
            title: "Age",
            summary: m.age != null ? `Set to ${m.age}` : `Not set, ${ASSUMED_AGE} assumed`,
            content: (
          <AgeField
            effect={
              m.age != null && m.hr_moderate != null ? (
                <>
                  At {m.age}, your hours count as Active from about {Math.round(m.hr_moderate)} bpm ({Math.round(m.hr_moderate + (m.age - ASSUMED_AGE) * LINE_PER_YEAR)} at the
                  assumed {ASSUMED_AGE}).
                </>
              ) : null
            }
          />
            ),
          },
        ]}
        cards={
          signals && myPatterns
            ? healthCards({
                data: signals,
                signals: null,
                dismissals,
                patterns: myPatterns,
                rating: signals.self_rating ? (
                  <SelfRating
                    spec={signals.self_rating}
                    who="me"
                    hour={last.t}
                    predicted={last.kss ?? null}
                    note={last.kss == null ? "Your own band's hours do not carry a prediction yet, so ratings are kept and compared once they do." : undefined}
                  />
                ) : undefined,
                body: (
                  <BodySignals
                    data={signals}
                    signals={null}
                    empty="Body signals are worked out for the sample snapshot only so far. For your own band they are not computed yet, so no card is shown here. That is not the same as nothing to flag."
                  />
                ),
                ranges: (
                  <PatternsPanel
                    map={data.map}
                    patterns={myPatterns}
                    data={signals}
                    me
                    name="You"
                    note={`Learned on this page from the ${m.rows.length} hours your band has sent so far. It updates as you wear it.`}
                  />
                ),
              })
            : undefined
        }
        action={
          <button type="button" className="btn" onClick={() => setShowSample(true)}>
            See the sample instead
          </button>
        }
      />
    );
  }

  if (!alias || !person) return <div className="notice">There is no sample data to show yet.</div>;
  const current = data.now.people.find((p) => p.alias === alias);

  let lead: string;
  if (linked && mine.status === "error") lead = `Your band could not be read just now (${mine.message}).`;
  else if (linked && mine.status === "ready" && !showSample) lead = "Your band is linked, but it has no readings from the last few days. Open the Sensor Bio app on your phone so it syncs.";
  else lead = "You are looking at a sample.";

  return (
    <PersonView
      key={alias}
      checkAlias={alias}
      map={data.map}
      mode="me"
      name="You"
      dot={dotText(alias)}
      eyebrow="My map · sample"
      rows={shownRows}
      usual={sampleUsual}
      circadian={person.circadian}
      hrModerate={aged?.line ?? person.hr_moderate}
      ageNote={aged ? `Worked out with your age of ${age}, as a what-if on this sample person. Resting heart rate is taken from their sleep.` : undefined}
      group={Object.values(data.timeline)}
      groupName={groupName}
      current={current}
      asOfDay={dayOf(data.now.as_of)}
      scaledBy={person.scaled_by}
      banner={
        <div className="sample-banner" role="note">
          <div>
            <strong>{lead}</strong> {person.label}&apos;s real week, shown the way your own map would look.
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
            {linked && showSample ? (
              <button type="button" className="btn btn-primary btn-small" onClick={() => setShowSample(false)}>
                Back to my own map
              </button>
            ) : AUTH_ENABLED && !linked ? (
              <Link href={account.signedIn ? "/account" : "/sign-up?redirect_url=%2Faccount"} className="btn btn-primary btn-small">
                {account.signedIn ? "Link my Sensor Bio band" : "Create an account to see your own"}
              </Link>
            ) : null}
          </div>
        </div>
      }
      cards={
        signals?.people[alias]
          ? healthCards({
              data: signals,
              signals: signals.people[alias].signals,
              who: alias,
              dismissals,
              patterns: signals.people[alias].patterns,
              rating:
                signals.self_rating && shownRows.length > 0 ? (
                  <SelfRating
                    spec={signals.self_rating}
                    who={alias}
                    hour={shownRows[shownRows.length - 1].t}
                    predicted={shownRows[shownRows.length - 1].kss ?? null}
                    note={`This is the sample, so the prediction is ${person.label}'s for their newest hour, not yours.`}
                  />
                ) : undefined,
              body: <BodySignals data={signals} signals={signals.people[alias].signals} who={alias} note={`This is the sample, so "you" on these cards means ${person.label}.`} />,
              ranges: <PatternsPanel map={data.map} patterns={signals.people[alias].patterns} data={signals} me name="You" note={`This is the sample, so these are ${person.label}'s ranges.`} />,
            })
          : undefined
      }
      settingsCards={[
        {
          id: "age",
          title: "Age",
          summary: age !== null ? `Set to ${age}` : `Not set, ${ASSUMED_AGE} assumed`,
          content: (
        <AgeField
          effect={
            aged && person.hr_moderate != null ? (
              <>
                With {person.label}&apos;s heart data, the line is {Math.round(aged.line)} bpm at {age} instead of {Math.round(person.hr_moderate)} at the assumed{" "}
                {ASSUMED_AGE}. {changeText(aged.changed, aged.leftActive)}
              </>
            ) : null
          }
        />
          ),
        },
      ]}
    />
  );
}
