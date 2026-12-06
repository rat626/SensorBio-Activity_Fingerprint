"use client";

import { useEffect, useMemo, useState } from "react";
import ClockRing, { type RingDot, type RingEvent, type RingPhase } from "./ClockRing";
import type { StripEvent } from "./DayStrip";
import Legend from "./Legend";
import type { CheckedPlan } from "./PlanBox";
import { clockTime, hasFit, riskyHours, usualRisk } from "@/lib/circadian";
import { useData } from "@/lib/data";
import { partsIn, SITE_TZ } from "@/lib/ics";
import { sleepSummary, windowLabel } from "@/lib/insights";
import { compareLines, lowRank, phaseArcs } from "@/lib/ring";
import { stateDef, usualStates } from "@/lib/states";
import { minutesLabel } from "@/lib/time";
import type { Circadian, MapData, StateKey } from "@/lib/types";

interface Props {
  map: MapData;
  me: boolean;
  name: string;
  /** The sample person shown, when it is one: left out of "the others" and of the compare list. */
  alias?: string;
  usual: (StateKey | null)[];
  circadian?: Circadian | null;
  sleep: { bedHour: number | null; wakeHour: number | null } | null;
  /** The shown day's calendar events, already checked for this person. */
  events: StripEvent[];
  /** A typed or spoken plan, already checked; drawn on the edge like events. */
  plan?: CheckedPlan[];
  dayName: string;
  /** What a flagged event means here. */
  flagNote: string;
}

const phasesOf = (map: MapData, usual: (StateKey | null)[]): RingPhase[] =>
  phaseArcs(usual).map((p) => {
    const def = stateDef(map, p.key);
    return { label: `Usually ${def.label}, ${windowLabel({ start: p.from, end: p.to })}`, color: def.color, from: p.from, to: p.to };
  });

const sleepArc = (s: { bedHour: number | null; wakeHour: number | null } | null) =>
  s && s.bedHour != null && s.wakeHour != null ? { from: s.bedHour, to: s.wakeHour } : null;

/** "Around the clock": the person's usual day on a 24-hour ring, and the same ring for a second person. */
export default function RingCard({ map, me, name, alias, usual, circadian, sleep, events, plan = [], dayName, flagNote }: Props) {
  const { data } = useData();
  const [friend, setFriend] = useState("");
  const [nowHour, setNowHour] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const p = partsIn(Date.now(), SITE_TZ);
      setNowHour(p.h + p.mi / 60);
    };
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);

  const phi = hasFit(circadian) ? circadian.phi : null;
  const others = useMemo(() => (data?.people ?? []).filter((p) => p.alias !== alias && hasFit(p.circadian) && p.circadian.source !== "group"), [data, alias]);
  const rank = phi != null && others.length > 0 ? lowRank(phi, others.map((p) => p.circadian!.phi)) : null;
  const timed = events.filter((e) => !e.occ.allDay);
  const ringEvents: RingEvent[] = timed.map((e) => ({
    label: e.occ.summary,
    start: e.occ.startMin / 60,
    dur: (e.occ.endMin - e.occ.startMin) / 60,
    flagged: e.flaggedHours.length > 0,
    note: e.flaggedHours.length > 0 ? flagNote : "no tired hour",
  }));
  const planMarks: RingEvent[] = plan.map((p) => ({
    label: p.label,
    start: (p.startMin % 1440) / 60,
    dur: (p.endMin - p.startMin) / 60,
    flagged: p.verdict === "rough",
    note: p.sleep ? "bedtime" : p.verdict === "rough" ? "rough time" : p.verdict === "asleep" ? "usually asleep" : "good time",
  }));
  const allMarks = [...ringEvents, ...planMarks];
  const dots: RingDot[] = [
    ...others.map((p) => ({ id: p.label, low: p.circadian!.phi })),
    ...(phi != null ? [{ id: me ? "You" : name, low: phi, self: true }] : []),
  ];
  const now = nowHour != null ? { hour: nowHour, label: `Now, ${clockTime(nowHour)}` } : null;
  const nowState = nowHour != null ? usual[Math.floor(nowHour) % 24] : null;
  const your = me ? "your" : "their";
  const poss = me ? "Your" : `${name}'s`;

  // The second person: a sample participant, drawn from the same public files.
  const other = useMemo(() => {
    const person = data?.people.find((p) => p.alias === friend);
    if (!data || !person) return null;
    const rows = data.timeline[friend] ?? [];
    const risk = usualRisk(rows);
    return { person, usual: usualStates(person, rows), sleep: sleepSummary(rows), risk, phi: hasFit(person.circadian) ? person.circadian.phi : null };
  }, [data, friend]);
  const otherEvents: RingEvent[] = other
    ? timed.map((e) => {
        const flagged = riskyHours(e.occ.startMin, e.occ.endMin, other.risk).length > 0;
        return { label: e.occ.summary, start: e.occ.startMin / 60, dur: (e.occ.endMin - e.occ.startMin) / 60, flagged, note: flagged ? "a usually tired hour" : "no usually tired hour" };
      })
    : [];
  const lines = other
    ? compareLines({ name: me ? "you are" : `${name} is`, poss, phi, usual }, { name: `${other.person.label} is`, poss: `${other.person.label}'s`, phi: other.phi, usual: other.usual }, (k) => stateDef(map, k).label)
    : [];
  const split = other ? timed.map((e, i) => ({ e, mine: ringEvents[i].flagged, theirs: otherEvents[i].flagged })).filter((x) => x.mine !== x.theirs) : [];

  const center = (p: number | null, r: { later: number; of: number } | null) =>
    p != null ? { big: clockTime(p), small: r ? ["heart rate lowest", `earlier than ${r.later} of ${r.of} others`] : ["heart rate lowest"] } : null;

  return (
    <section className="panel ring-panel">
      <div className="panel-head">
        <div>
          <h2>{me ? "Your day, around the clock" : `${name}'s day, around the clock`}</h2>
          <p className="lead">
            A 24-hour clock with midnight at the top. The band is {your} usual state at each hour, the dark inner line is {your} usual sleep
            {timed.length > 0 ? `, the marks on the outer edge are ${dayName}'s calendar events` : ""}{plan.length > 0 ? `${timed.length > 0 ? " and" : ", and the marks on the outer edge are"} your typed plan (red = rough time)` : ""}. Each dot is the hour one person&apos;s heart rate is lowest: the
            dark dot is {me ? "you" : name}, the grey dots are the sample participants. The hand is the time now.
          </p>
        </div>
      </div>
      <Legend map={map} withAsleep />
      <div className={other ? "ring-pair is-two" : "ring-pair"}>
        <figure className="ring-fig">
          {other && <figcaption>{me ? "You" : name}</figcaption>}
          <ClockRing title={`${poss} usual day on a 24-hour clock`} phases={phasesOf(map, usual)} sleep={sleepArc(sleep)} events={allMarks} dots={dots} center={center(phi, rank)} now={now} />
        </figure>
        {other && (
          <figure className="ring-fig">
            <figcaption>{other.person.label}</figcaption>
            <ClockRing
              title={`${other.person.label}'s usual day on a 24-hour clock`}
              phases={phasesOf(map, other.usual)}
              sleep={sleepArc(other.sleep)}
              events={otherEvents}
              dots={other.phi != null ? [{ id: other.person.label, low: other.phi, self: true }] : []}
              center={center(other.phi, null)}
              now={now}
            />
          </figure>
        )}
        <div className="ring-side">
          {now && nowState && (
            <p className="ring-now-line">
              <strong>{now.label}.</strong> {me ? "You are" : `${name} is`} usually {stateDef(map, nowState).label} at this hour.
            </p>
          )}
          <label className="ring-compare">
            <span>Compare with a friend</span>
            <select value={friend} onChange={(e) => setFriend(e.target.value)}>
              <option value="">Nobody</option>
              {(data?.people ?? [])
                .filter((p) => p.alias !== alias)
                .map((p) => (
                  <option key={p.alias} value={p.alias}>
                    {p.label}
                  </option>
                ))}
            </select>
          </label>
          {other ? (
            <ul className="ring-lines">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
              {split.map(({ e, mine }) => (
                <li key={e.occ.id + e.occ.day}>
                  {minutesLabel(e.occ.startMin)} {e.occ.summary}: {mine ? `a tired hour for ${me ? "you" : name}, not usually for ${other.person.label}` : `fine for ${me ? "you" : name}, a usually tired hour for ${other.person.label}`}.
                </li>
              ))}
              {timed.length > 0 && split.length === 0 && <li>{dayName}&apos;s events land the same way for both.</li>}
            </ul>
          ) : (
            <p className="note">Pick a sample participant to see the same clock for them, side by side.</p>
          )}
          <p className="note">
            {other && timed.length > 0 ? "The second person's events are checked against their usual hours. " : ""}The ring is adapted from Tarun&apos;s Circadian Fingerprint project. It is a clock; the state map is a separate picture and is not one.
          </p>
        </div>
      </div>
    </section>
  );
}
