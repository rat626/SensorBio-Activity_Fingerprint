"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import AskBox, { useAskEnabled } from "@/components/AskBox";
import RingCard from "./RingCard";
import SleepRing from "./SleepRing";
import PlanBox, { type CheckedPlan } from "./PlanBox";
import SectionCards, { type SectionCard } from "@/components/SectionCards";
import CalendarImport from "@/components/CalendarImport";
import CircadianCard from "@/components/CircadianCard";
import DayStrip, { disagrees, type StripEvent } from "@/components/DayStrip";
import FlowSection from "@/components/FlowSection";
import HourProfileChart from "@/components/HourProfileChart";
import Legend from "@/components/Legend";
import OutlookPanel from "@/components/OutlookPanel";
import RiskLine from "@/components/RiskLine";
import StateMap from "@/components/StateMap";
import StateRules from "@/components/StateRules";
import WakeGauge from "@/components/WakeGauge";
import { useCalendar } from "@/lib/calendarStore";
import { CHAT_STATES, type ChatContext, type ChatState } from "@/lib/chat";
import { circleNote, clockTime, hasFit, riskyHours, sleepiness, sleepinessSentence, sleepinessShort, usualRisk } from "@/lib/circadian";
import { SOURCES_URL } from "@/lib/config";
import { assignLanes, expandEvents, fatiguedHours, type Occurrence } from "@/lib/ics";
import { bestWindow, hourProfile, sleepSummary, wakeClock, windowLabel } from "@/lib/insights";
import { ageLabel } from "@/lib/live";
import { aboutHour, ageWords, describeOutlook, effectiveNote, heroVerdict, isStaleAge, riskForDay, windowDays } from "@/lib/outlook";
import { fingerprintSentence, stateDef } from "@/lib/states";
import { addDays, dayLabel, dayOf, hourLabel, hourOf, minutesLabel } from "@/lib/time";
import type { Circadian, MapData, StateKey, TimelineRow } from "@/lib/types";

export interface PersonViewProps {
  map: MapData;
  /** "me" speaks to the reader ("you"); "member" speaks about someone on a team. */
  mode: "me" | "member";
  /** Name used in sentences about a member, for example "Participant G". */
  name: string;
  /** One or two characters for the avatar. */
  dot: string;
  /** Small line above the state word. */
  eyebrow: string;
  /** Every recorded hour, oldest first. */
  rows: TimelineRow[];
  /** Usual state for each hour of the day. */
  usual: (StateKey | null)[];
  /** Everyone's rows, one list per person: the fallback pattern when this person has too little data. */
  group?: TimelineRow[][];
  /** What that fallback is called in sentences. */
  groupName?: string;
  /** The engine's circadian fit of this person's heart rate, when there is one. */
  circadian?: Circadian | null;
  /** Heart rate (bpm) at or above which an hour counts as Active for this person, when the engine gives one. */
  hrModerate?: number | null;
  /** Said in the rules panel in place of "age 25 is assumed", when a real age set the line. */
  ageNote?: string;
  current?: { state: StateKey; live?: boolean; reading_age_minutes?: number | null; possibly_asleep?: { label: string; note: string; basis?: "own" | "group" }; measured_state?: StateKey; hr?: number | null; rmssd?: number | null };
  /** The day the data ends on, used to name "today". */
  asOfDay: string;
  /** "group" when the readings are compared with the team's averages. */
  scaledBy?: string;
  /** False when these are the reader's own readings. Sample participants otherwise. */
  sample?: boolean;
  /** Shown above everything, for example the sample-data notice. */
  banner?: ReactNode;
  /** Button or link at the right of the header. */
  action?: ReactNode;
  /** Summary cards from the page: the health sections (rating, body signals, own ranges). Shown after Calendar and Ask. */
  cards?: SectionCard[];
  /** Summary cards shown last, for settings such as age. */
  settingsCards?: SectionCard[];
  /** False leaves out the calendar section and every calendar sentence (Team mode). */
  calendar?: boolean;
  /** Sample person's alias: adds their own count to the first check of the sleepiness model. */
  checkAlias?: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const hours1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");

export default function PersonView({ map, mode, name, dot, eyebrow, rows: allRows, usual, group, groupName, circadian, hrModerate, ageNote, current, asOfDay, scaledBy, sample = true, banner, action, cards: pageCards = [], settingsCards = [], calendar: withCalendar = true, checkAlias }: PersonViewProps) {
  const me = mode === "me";
  const subject = me ? "You" : name;
  const your = me ? "your" : "their";
  const Your = me ? "Your" : `${name}'s`;
  const askOn = useAskEnabled();
  const [day, setDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [plan, setPlan] = useState<CheckedPlan[]>([]);

  const days = useMemo(() => [...new Set(allRows.map((r) => dayOf(r.t)))].sort(), [allRows]);
  const linkedCalendar = useCalendar();
  const cal = withCalendar ? linkedCalendar : null;
  // Calendar events from the first recorded day to two weeks past the newest data.
  const occurrences = useMemo(() => {
    if (!cal) return [];
    return expandEvents(cal.events, days[0] ?? addDays(asOfDay, -7), addDays(asOfDay, 14));
  }, [cal, asOfDay, days]);
  // Days that have events but no readings yet show the usual pattern as a forecast.
  const forecastDays = useMemo(() => {
    const lastData = days[days.length - 1] ?? "";
    return [...new Set(occurrences.map((o) => o.day))].filter((d) => d > lastData).slice(0, 7);
  }, [occurrences, days]);
  const allDays = [...days, ...forecastDays];
  const activeDay = day && allDays.includes(day) ? day : (days[days.length - 1] ?? forecastDays[0] ?? null);
  const isForecast = !!activeDay && !days.includes(activeDay);
  // Calendar check. With the engine's predicted sleepiness, an event is flagged where it is 7 of 9
  // or more (fatigue_risk of 1.0 or more): on a recorded day from that day's hours, on a later day from the usual risk at that
  // clock hour. Without it, the older check against usually Fatigued hours is used.
  const riskUsual = useMemo(() => usualRisk(allRows), [allRows]);
  const hasRisk = riskUsual.some((r) => r != null);
  // Risk per hour of a day: recorded hours as they were; hours after the newest reading from the
  // sleepiness model carried forward (an event then means being awake), then the usual risk at that hour.
  const riskOn = useMemo(() => {
    const cache: Record<string, (number | null)[]> = {};
    return (d: string) => (cache[d] ??= riskForDay(d, allRows, riskUsual));
  }, [allRows, riskUsual]);
  const flagHours = useMemo(
    () => (o: Occurrence) => (o.allDay ? [] : hasRisk ? riskyHours(o.startMin, o.endMin, riskOn(o.day)) : fatiguedHours(o, usual)),
    [hasRisk, riskOn, usual],
  );
  // A typed or spoken plan is checked with the same rule as a calendar event on a later day: the usual value at that clock hour.
  const checkPlan = useMemo(
    () => (startMin: number, endMin: number): CheckedPlan["verdict"] => {
      const span = { id: "plan", summary: "", day: "", startMin, endMin, allDay: false };
      if ((hasRisk ? riskyHours(startMin, endMin, riskUsual) : fatiguedHours(span, usual)).length > 0) return "rough";
      for (let h = Math.floor(startMin / 60); h * 60 < endMin && h < 24; h++) if (usual[h] === "asleep") return "asleep";
      return "good";
    },
    [hasRisk, riskUsual, usual],
  );
  const stripEvents: StripEvent[] = useMemo(() => {
    const todays = occurrences.filter((o) => o.day === activeDay);
    const timed = todays.filter((o) => !o.allDay);
    const lanes = assignLanes(timed);
    return [
      ...todays.filter((o) => o.allDay).map((occ) => ({ occ, lane: 0, flaggedHours: [] })),
      ...timed.map((occ, i) => ({ occ, lane: lanes[i], flaggedHours: flagHours(occ) })),
    ];
  }, [occurrences, activeDay, flagHours]);
  const flaggedTotal = useMemo(() => occurrences.filter((o) => flagHours(o).length > 0).length, [occurrences, flagHours]);

  const byDay = useMemo(() => {
    const out: Record<string, (TimelineRow | undefined)[]> = {};
    for (const r of allRows) (out[dayOf(r.t)] ??= Array(24).fill(undefined))[hourOf(r.t)] = r;
    return out;
  }, [allRows]);
  const rows = useMemo(() => (activeDay && byDay[activeDay]) || (Array(24).fill(undefined) as (TimelineRow | undefined)[]), [byDay, activeDay]);

  // Fingerprint: hours spent on each circle over every recorded day, and the path through the day shown.
  const visits = useMemo(() => {
    const v: Record<string, number> = {};
    for (const r of allRows) if (r.node) v[r.node] = (v[r.node] ?? 0) + 1;
    return v;
  }, [allRows]);
  const dayPath = useMemo(() => {
    const path: string[] = [];
    for (const r of rows) if (r?.node && path[path.length - 1] !== r.node) path.push(r.node);
    return path;
  }, [rows]);

  const profile = useMemo(() => hourProfile(allRows), [allRows]);
  const strainedWindow = useMemo(() => bestWindow(profile, (p) => p.strained), [profile]);
  const restedWindow = useMemo(() => bestWindow(profile, (p) => p.counts.rested ?? 0), [profile]);
  const activeWindow = useMemo(() => bestWindow(profile, (p) => p.counts.active ?? 0), [profile]);
  const sleep = useMemo(() => sleepSummary(allRows), [allRows]);
  const clock = useMemo(() => wakeClock(allRows), [allRows]);
  const fatiguedRows = useMemo(() => allRows.filter((r) => r.state === "fatigued"), [allRows]);
  const strainedTotal = allRows.filter((r) => r.state === "fatigued" || r.state === "recovering").length;
  const awakeTotal = allRows.filter((r) => r.state !== "asleep").length;

  const latestRow = allRows[allRows.length - 1];
  const currentState = stateDef(map, current?.state ?? latestRow?.state);
  const latestWith = (pick: (r: TimelineRow) => number | null | undefined) => {
    for (let i = allRows.length - 1; i >= 0 && i >= allRows.length - 6; i--) {
      const v = pick(allRows[i]);
      if (v != null) return v;
    }
    return null;
  };
  // A live reading carries its own newest heart numbers, which are newer than any stored hour.
  const latestHr = (current?.live ? current.hr : null) ?? latestWith((r) => r.hr);
  const latestHrv = (current?.live ? current.rmssd : null) ?? latestWith((r) => r.rmssd);

  const lastHour = rows.reduce((acc, r, h) => (r ? h : acc), -1);
  const selected = picked != null && rows[picked] ? picked : lastHour >= 0 ? lastHour : null;
  const sel = selected != null ? rows[selected] : undefined;
  const selRisk = sleepiness(sel);
  // Only where the engine wrote model values: a linked band's own hours carry none.
  const selNote = hasRisk ? circleNote(sel, map.nodes.find((n) => n.id === sel?.node)?.kss) : null;

  const present = rows.filter((r): r is TimelineRow => !!r);
  const tally = [...map.states.map((s) => s.key), "asleep"].map((key) => ({
    def: stateDef(map, key),
    hours: present.filter((r) => r.state === key).length,
  }));
  const nDisagree = present.filter((r) => disagrees(r)).length;
  const isToday = activeDay === asOfDay;
  const hoursAxis = Array.from({ length: 24 }, (_, h) => h);

  // The lead: what is likely next, the upcoming calendar event it touches, and the hardest hours.
  const outlook = useMemo(
    () =>
      describeOutlook({
        me,
        name,
        rows: allRows,
        group: group ?? [],
        groupName: groupName ?? "the sample team",
        current: current?.state ?? latestRow?.state ?? "rested",
        label: (k) => stateDef(map, k).label,
        usual,
        ageMinutes: current?.reading_age_minutes,
        live: current?.live,
        snapshot: sample,
      }),
    [me, name, allRows, group, groupName, current?.state, current?.reading_age_minutes, current?.live, sample, latestRow?.state, map, usual],
  );
  // An old reading is shown as "last seen", and nothing on the page speaks about now.
  const stale = isStaleAge(current?.reading_age_minutes, current?.live);
  // A live reading that looks like sleep (the engine's rule): hours awake and predicted sleepiness are not reliable for it.
  const maybeAsleep = current?.live ? current.possibly_asleep : undefined;
  const lastSeen = latestRow ? hourLabel(hourOf(latestRow.t)) : null;
  const lastSeenHour = latestRow ? hourOf(latestRow.t) : null;
  // Predicted sleepiness was already 7 of 9 or more at the newest reading.
  const likelyTired = !!latestRow && (current?.state ?? latestRow.state) === latestRow.state && latestRow.state !== "asleep" && !!sleepiness(latestRow)?.severe;
  // The same case as heroVerdict's "rested by heart readings, but predicted sleepiness is severe": fresh, not Asleep, not Fatigued.
  const likelyTiredNow = likelyTired && !stale && !maybeAsleep && (current?.state ?? latestRow?.state) !== "fatigued";
  const verdict = useMemo(() => {
    if (!latestRow) return null;
    const state = current?.state ?? latestRow.state;
    const s = latestRow.state === state ? sleepiness(latestRow) : null;
    return heroVerdict({ state, label: stateDef(map, state).label, kss: s?.kss ?? null, severe: !!s?.severe, hoursAwake: clock && !clock.asleep ? clock.hoursAwake : null, stale });
  }, [latestRow, current?.state, map, clock, stale]);
  // Events from the newest reading's day onwards, for the calendar section near the top.
  const upcoming = useMemo(() => {
    if (!latestRow) return [];
    const nowDay = dayOf(latestRow.t);
    return occurrences
      .filter((o) => o.day >= nowDay)
      .sort((a, b) => a.day.localeCompare(b.day) || a.startMin - b.startMin)
      .slice(0, 8)
      .map((occ) => ({ occ, flaggedHours: flagHours(occ) }));
  }, [latestRow, occurrences, flagHours]);
  const calendarLine = useMemo(() => {
    if (!latestRow || !withCalendar) return null;
    if (!cal) return { text: "No calendar is linked yet. Link one to check upcoming events against this.", flagged: false };
    const nowDay = dayOf(latestRow.t);
    const nowHour = hourOf(latestRow.t);
    const upcoming = occurrences
      .filter((o) => !o.allDay && o.day <= addDays(nowDay, 2) && (o.day > nowDay || (o.day === nowDay && o.endMin > (nowHour + 1) * 60)))
      .sort((a, b) => a.day.localeCompare(b.day) || a.startMin - b.startMin);
    const hit = upcoming
      .map((o) => ({ o, hours: flagHours(o).filter((h) => o.day > nowDay || h > nowHour) }))
      .filter((x) => x.hours.length > 0);
    if (upcoming.length === 0) return { text: "Nothing is on the calendar for the next two days.", flagged: false };
    const what = hasRisk ? "predicted sleepiness is 7 of 9 or more" : `${me ? "you are" : `${name} is`} usually Fatigued`;
    if (hit.length === 0) {
      return { text: `None of the ${upcoming.length} ${upcoming.length === 1 ? "event" : "events"} in the next two days falls in an hour where ${what}.`, flagged: false };
    }
    const { o, hours } = hit[0];
    const when = `${o.day === nowDay ? "today" : dayLabel(o.day)}, ${minutesLabel(o.startMin)} to ${minutesLabel(o.endMin)}`;
    const more = hit.length - 1;
    return {
      text: `"${o.summary}" (${when}) runs into hours where ${what}, from ${hourLabel(hours[0])}. Consider moving it earlier, shortening it or taking a break first.${
        more > 0 ? ` ${more} more upcoming ${more === 1 ? "event is" : "events are"} flagged.` : ""
      }`,
      flagged: true,
    };
  }, [latestRow, withCalendar, cal, occurrences, flagHours, hasRisk, me, name]);
  const worstLine = useMemo(() => {
    if (!strainedWindow) return null;
    const d = windowDays(allRows, strainedWindow, (r) => r.state === "recovering" || r.state === "fatigued");
    const reliably = d.days >= 2 && d.days / d.of >= 0.5;
    return `${reliably ? "Reliably" : "So far, most often"} ${windowLabel(strainedWindow)}. ${me ? "You were" : `${name} was`} Recovering or Fatigued in ${strainedWindow.matches} of ${
      strainedWindow.total
    } recorded hours there, on ${d.days} of ${d.of} ${d.of === 1 ? "day" : "days"}.`;
  }, [strainedWindow, allRows, me, name]);

  // What the "Ask about my day" assistant is given: only numbers and sentences already on this page.
  const chatContext = useMemo<ChatContext | null>(() => {
    if (!latestRow) return null;
    const known = (x: string | null | undefined): ChatState | null => (CHAT_STATES.includes(x as ChatState) ? (x as ChatState) : null);
    const nowState = known(current?.state ?? latestRow.state);
    if (!nowState) return null;
    const nowDay = dayOf(latestRow.t);
    const nowHour = hourOf(latestRow.t);
    const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const events = cal
      ? occurrences
          .filter((o) => !o.allDay && o.day <= addDays(nowDay, 2) && (o.day > nowDay || (o.day === nowDay && o.endMin > (nowHour + 1) * 60)))
          .sort((a, b) => a.day.localeCompare(b.day) || a.startMin - b.startMin)
          .slice(0, 12)
          .map((o) => ({
            title: o.summary,
            day: o.day,
            start: hhmm(o.startMin),
            end: hhmm(o.endMin),
            flagged: flagHours(o).some((h) => o.day > nowDay || h > nowHour),
          }))
      : undefined;
    return {
      subject: name,
      sample,
      as_of: latestRow.t,
      now: { state: nowState, sleepiness: sleepiness(latestRow)?.kss ?? null, reading_age_minutes: current?.reading_age_minutes ?? null },
      headline: outlook?.headline,
      advice: outlook?.advice ?? undefined,
      evidence: outlook?.evidence,
      calendar_line: calendarLine?.text,
      hardest_hours: worstLine ?? undefined,
      day: {
        date: activeDay,
        hours: rows.flatMap((r, h) => {
          const st = known(r?.state);
          return r && st ? [{ h, state: st, sleepiness: sleepiness(r)?.kss ?? null }] : [];
        }),
      },
      usual: usual.map((u) => known(u)),
      sleep: sleep ? { usual_bed_hour: sleep.bedHour, usual_wake_hour: sleep.wakeHour, average_hours: sleep.averageHours, nights: sleep.nights } : undefined,
      events,
    };
  }, [latestRow, current?.state, current?.reading_age_minutes, cal, occurrences, flagHours, name, sample, outlook, calendarLine, worstLine, activeDay, rows, usual, sleep]);

  const stateLine = current?.live
    ? `Live from ${your} band, reading ${ageLabel(current.reading_age_minutes ?? undefined)}.`
    : latestRow
      ? stale
        ? `Last seen at ${lastSeen} on ${dayLabel(dayOf(latestRow.t))}, ${ageWords(current?.reading_age_minutes ?? 0)} ${sample ? "before this snapshot" : "ago"}. The band has not synced since.`
        : `From ${your} newest synced hour, ${lastSeen} on ${dayLabel(dayOf(latestRow.t))}.`
      : "No readings yet.";

  const calendarContent = (
      <section className="panel" id="calendar">
        <p className="sub">Each event is checked against {hasRisk ? "predicted sleepiness" : "usually Fatigued hours"}, so a meeting or a drive in a tired hour is flagged before it happens.</p>
        <CalendarImport
          summary={cal ? `${occurrences.length} ${occurrences.length === 1 ? "event" : "events"} in range, ${flaggedTotal} ${hasRisk ? "with predicted sleepiness of 7 or more" : "in usually Fatigued hours"}` : null}
        />
        {cal && (
          <>
            <h3 className="cal-day">Coming up</h3>
            {upcoming.length === 0 ? (
              <p className="sub">Nothing on the calendar from {latestRow ? dayLabel(dayOf(latestRow.t)) : "today"} on.</p>
            ) : (
              <ul className="event-list">
                {upcoming.map((e) => (
                  <li key={e.occ.id} className={e.flaggedHours.length ? "is-flagged" : undefined}>
                    <span className="event-time">
                      {dayLabel(e.occ.day)}, {e.occ.allDay ? "all day" : `${minutesLabel(e.occ.startMin)} to ${minutesLabel(e.occ.endMin)}`}
                    </span>
                    <span className="event-name">{e.occ.summary}</span>
                    <span className="event-verdict">
                      {e.flaggedHours.length > 0 ? (
                        <>
                          <span className="event-flag" aria-hidden="true">
                            !
                          </span>
                          {hasRisk ? "Predicted sleepiness 7 or more at" : "Usually Fatigued at"} {e.flaggedHours.map((h) => hourLabel(h, true)).join(", ")}
                        </>
                      ) : e.occ.allDay ? (
                        "Not checked"
                      ) : (
                        hasRisk ? "Predicted sleepiness stays under 7" : "No clash with usual Fatigued hours"
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <PlanBox me={me} check={checkPlan} roughNote={hasRisk ? "usual predicted sleepiness of 7 or more at that hour" : "usually Fatigued at that hour"} onChange={setPlan} />
        <details className="howto fineprint">
          <summary>How events are checked</summary>
          <p>
          {hasRisk
            ? `Events are checked against predicted sleepiness on the 9-point Karolinska scale, from the three-process model of alertness run on ${me ? "your" : "this person's"} real sleep and wake times with its published default settings. An event is flagged where predicted sleepiness is 7 or more (severe sleepiness): for recorded hours from that hour's value, for the hours ahead from the same model carried forward as if ${me ? "you" : "they"} stay awake, and further out from the usual value at that hour. It is a group-average model, not a measurement of ${me ? "you" : "this person"}.`
            : `Events are checked against the hours ${me ? "you are" : "this person is"} usually Fatigued. This is a rough forecast from a few days of data, not a prediction.`}
          </p>
        </details>
      </section>
  );
  const clockContent = hasFit(circadian) ? (
    <CircadianCard
          me={me}
          name={name}
          fit={circadian}
          rows={rows}
          dayName={activeDay ? dayLabel(activeDay) : "the day shown"}
          nowHour={latestRow && activeDay === dayOf(latestRow.t) ? hourOf(latestRow.t) : null}
        />
  ) : null;
  const usualContent = (
    <>
      {latestRow && (
        <FlowSection
          map={map}
          me={me}
          name={name}
          rows={allRows}
          group={group ?? []}
          groupName={groupName ?? "the sample team"}
          usual={usual}
          current={current?.state ?? latestRow.state}
          hour={hourOf(latestRow.t)}
          days={days.length}
          strained={strainedWindow}
        />
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>When {me ? "you are" : `${name} is`} usually most tired</h2>
            <p className="lead">
              {strainedWindow
                ? `${me ? "You are" : `${name} is`} most often Recovering or Fatigued from ${windowLabel(strainedWindow)}: ${strainedWindow.matches} of ${strainedWindow.total} recorded hours there (${pct(strainedWindow.share)}).`
                : `No Recovering or Fatigued hours have been recorded for ${me ? "you" : name} yet.`}
            </p>
            <p className="sub">
              Each column is an hour of the day, split by how often {me ? "you were" : "they were"} in each state across {days.length} recorded{" "}
              {days.length === 1 ? "day" : "days"}. Recovering and Fatigued hours sit at the bottom so they are easy to compare.
            </p>
          </div>
          <Legend map={map} withAsleep />
        </div>
        <HourProfileChart map={map} profile={profile} highlight={strainedWindow} />
        <div className="insights">
          <div className="insight">
            <span className="insight-label">Hardest hours</span>
            <span className="insight-value">{strainedWindow ? windowLabel(strainedWindow) : "Not seen yet"}</span>
            <span className="insight-note">
              {awakeTotal > 0 ? `${pct(strainedTotal / awakeTotal)} of all waking hours were Recovering or Fatigued` : "No waking hours recorded"}
            </span>
          </div>
          <div className="insight">
            <span className="insight-label">Most rested</span>
            <span className="insight-value">{restedWindow ? windowLabel(restedWindow) : "Not seen yet"}</span>
            <span className="insight-note">{restedWindow ? `Rested in ${pct(restedWindow.share)} of recorded hours there` : "No Rested hours recorded"}</span>
          </div>
          <div className="insight">
            <span className="insight-label">Most active</span>
            <span className="insight-value">{activeWindow ? windowLabel(activeWindow) : "Not seen yet"}</span>
            <span className="insight-note">{activeWindow ? `Active in ${pct(activeWindow.share)} of recorded hours there` : "No Active hours recorded"}</span>
          </div>
          <div className="insight">
            <span className="insight-label">Usual sleep</span>
            <span className="insight-value">
              {sleep && sleep.bedHour != null && sleep.wakeHour != null ? windowLabel({ start: sleep.bedHour, end: sleep.wakeHour }) : "Not seen yet"}
            </span>
            <span className="insight-note">
              {sleep ? `${hours1(sleep.averageHours)} h a night over ${sleep.nights} ${sleep.nights === 1 ? "night" : "nights"}` : "No full night recorded"}
            </span>
          </div>
          <div className="insight">
            <span className="insight-label">Fatigued hours</span>
            <span className="insight-value">{fatiguedRows.length}</span>
            <span className="insight-note">
              {fatiguedRows.length
                ? `Seen at ${[...new Set(fatiguedRows.map((r) => hourOf(r.t)))].sort((a, b) => ((a + 12) % 24) - ((b + 12) % 24)).map((h) => hourLabel(h, true)).join(", ")}`
                : "Low HRV with a raised heart rate, awake past the 16 h mark, and predicted sleepiness of 7 or more"}
            </span>
          </div>
        </div>
        <p className="footnote">
          Recovering and Fatigued both mean low HRV together with a raised heart rate, measured against {me ? "your" : "the person's"} own averages. Recovering becomes Fatigued once time awake plus
          missed sleep passes about 16 hours (15.84 in the study){hasRisk ? " and predicted sleepiness reaches 7 of 9" : ""}. The thresholds come from published studies, listed in the{" "}
          <a className="link" href={SOURCES_URL} target="_blank" rel="noreferrer">
            sources
          </a>
          . With {days.length} {days.length === 1 ? "day" : "days"} of data this is an early pattern, not a diagnosis.
        </p>
        <StateRules withClock={hasRisk} hrModerate={hrModerate} hrWhose={me ? "you" : name} ageNote={ageNote} checkAlias={checkAlias} />
      </section>
    </>
  );
  const daysContent = (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>{isForecast ? "Upcoming day" : isToday ? "Today, midnight to now" : "Whole day"}</h2>
            <div className="day-tabs" role="tablist" aria-label="Day">
              {allDays.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={d === activeDay}
                  className={d === activeDay ? "day-tab is-active" : "day-tab"}
                  onClick={() => {
                    setDay(d);
                    setPicked(null);
                  }}
                >
                  {dayLabel(d)}
                  {!days.includes(d) ? " (forecast)" : ""}
                </button>
              ))}
            </div>
          </div>
          <Legend map={map} withAsleep />
        </div>

        <DayStrip
          map={map}
          rows={rows}
          selected={selected}
          onSelect={setPicked}
          events={stripEvents}
          forecast={isForecast ? usual : null}
          flagNote={hasRisk ? "Predicted sleepiness 7 of 9 or more then." : undefined}
        />
        {!isForecast && <RiskLine rows={rows} />}

        <div className="hour-detail" aria-live="polite">
          {sel && selected != null ? (
            <>
              <div className="hour-detail-main">
                <span className="hour-time">{hourLabel(selected)}</span>
                <span className="chip">
                  <span className="swatch" style={{ background: stateDef(map, sel.state).color }} />
                  {stateDef(map, sel.state).label}
                </span>
                {sel.workout && <span className="chip">Workout</span>}
                {selRisk && (
                  <span className={`chip${selRisk.severe ? " chip-risk" : ""}`} title={sleepinessSentence(selRisk)}>
                    {sleepinessShort(selRisk)}
                    {selRisk.severe ? ", severe" : ""}
                  </span>
                )}
              </div>
              <dl className="stats">
                <div>
                  <dt>Heart rate</dt>
                  <dd>{sel.hr != null ? `${Math.round(sel.hr)} bpm` : "No reading"}</dd>
                </div>
                <div>
                  <dt>HRV</dt>
                  <dd>{sel.rmssd != null ? `${Math.round(sel.rmssd)} ms` : "No reading"}</dd>
                </div>
                <div>
                  <dt>Steps</dt>
                  <dd>{sel.steps != null ? Math.round(sel.steps).toLocaleString("en-US") : "No reading"}</dd>
                </div>
                {sel.effective_awake != null && sel.hours_awake != null && (
                  <div>
                    <dt>Awake, with missed sleep</dt>
                    <dd title="Hours awake plus last night's missed sleep against 8.16 h. The Fatigued rule compares this with 15.84 h.">
                      {sel.effective_awake.toFixed(1)} h ({sel.hours_awake.toFixed(1)} h awake)
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Sleep-only estimate</dt>
                  <dd>
                    {sel.sleep_only_state ? stateDef(map, sel.sleep_only_state).label : "None"}
                    {disagrees(sel) ? " (disagrees)" : ""}
                  </dd>
                </div>
              </dl>
              {selNote && <p className="footnote hour-note">{selNote}</p>}
              {effectiveNote(sel.state, sel.effective_awake) && <p className="footnote hour-note">{effectiveNote(sel.state, sel.effective_awake)}</p>}
            </>
          ) : (
            <p className="sub">
              {isForecast ? `No readings for this day yet. The strip shows ${your} usual state at each hour.` : "No readings for this day yet."}
            </p>
          )}
        </div>

        {!isForecast && (
          <>
            <div className="tiles">
              {tally.map((t) => (
                <div key={t.def.key} className="tile">
                  <span className="tile-label">
                    <span className="swatch" style={{ background: t.def.color }} />
                    {t.def.label}
                  </span>
                  <span className="tile-value">
                    {t.hours}
                    <small> h</small>
                  </span>
                </div>
              ))}
            </div>
            <p className="sub">
              {nDisagree === 0
                ? "The sleep-only estimate matched the measured state in every hour."
                : `In ${nDisagree} of ${present.length} hours the measured state differs from what sleep and wake times alone would suggest.`}
            </p>
          </>
        )}
      </section>

      {days.length > 1 && (
        <section className="panel">
          <h2>Every recorded day</h2>
          <p className="sub">One row per day, one column per hour. Pick a row to open that day above.</p>
          <div className="week" role="table" aria-label="State for each hour of each recorded day">
            <div className="week-row week-head" role="row">
              <span role="columnheader">Day</span>
              <span className="board-cells board-axis" role="columnheader" aria-label="Hour of the day">
                {hoursAxis.map((h) => (
                  <span key={h}>{h % 3 === 0 ? hourLabel(h, true) : ""}</span>
                ))}
              </span>
            </div>
            {[...days].reverse().map((d) => (
              <button
                key={d}
                type="button"
                role="row"
                className={`week-row week-day${d === activeDay ? " is-active" : ""}`}
                onClick={() => {
                  setDay(d);
                  setPicked(null);
                }}
              >
                <span role="cell" className="week-name">
                  {dayLabel(d)}
                </span>
                <span className="board-cells" role="cell">
                  {hoursAxis.map((h) => {
                    const r = byDay[d]?.[h];
                    return (
                      <span
                        key={h}
                        className={`board-cell${r ? "" : " is-empty"}${r?.workout ? " is-workout" : ""}`}
                        style={r ? { background: stateDef(map, r.state).color } : undefined}
                        title={`${dayLabel(d)}, ${hourLabel(h)}: ${r ? stateDef(map, r.state).label : "no reading"}${r?.workout ? ", workout" : ""}`}
                      />
                    );
                  })}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
  const fingerprintContent = (
          <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{Your} fingerprint</h2>
              <p className="lead">{fingerprintSentence(subject, allRows, map, me)}</p>
              <p className="sub">
                This is the shared state map with only {me ? "your" : "this person's"} circles lit up. A bigger circle means more hours were spent there, over{" "}
                {days.length} recorded {days.length === 1 ? "day" : "days"}. Faded circles are states other people reach but {me ? "you have" : "this person has"} not.
                {dayPath.length > 1 && activeDay ? ` The dotted line is the path through ${dayLabel(activeDay)}, ending at the dot.` : ""}
              </p>
            </div>
            <Legend map={map} />
          </div>
          <StateMap
            map={map}
            visits={visits}
            trail={dayPath}
            noShelf
            order={[dot]}
            placements={
              dayPath.length
                ? [{ alias: dot, label: subject, node: dayPath[dayPath.length - 1], state: map.nodes.find((n) => n.id === dayPath[dayPath.length - 1])?.state ?? "rested" }]
                : []
            }
          />
          <p className="footnote">
            {scaledBy === "group"
              ? `${me ? "You have" : "This person has"} under a day of data, so the readings are compared with the group's averages for now.`
              : `Readings are compared with ${me ? "your" : "this person's"} own averages, so the same heart rate can land two people on different circles.`}
          </p>
        </section>
  );

  const dayCount = `${days.length} ${days.length === 1 ? "day" : "days"}`;
  const sectionCards: SectionCard[] = [
    {
      id: "ring",
      title: "Around the clock",
      summary: hasFit(circadian) ? `Heart rate lowest about ${clockTime(circadian.phi)}` : `${Your} usual day on a 24-hour clock`,
      content: (
        <RingCard
          map={map}
          me={me}
          name={name}
          alias={checkAlias}
          usual={usual}
          circadian={circadian}
          sleep={sleep}
          events={stripEvents}
          plan={plan}
          dayName={activeDay ? dayLabel(activeDay) : "the day shown"}
          flagNote={hasRisk ? "predicted sleepiness 7 of 9 or more" : "a usually Fatigued hour"}
        />
      ),
    },
    ...(withCalendar
      ? [
          {
            id: "calendar",
            title: "Calendar",
            summary: cal ? (flaggedTotal > 0 ? `${flaggedTotal} ${flaggedTotal === 1 ? "event" : "events"} in a tired hour` : `${upcoming.length} coming up, none in a tired hour`) : "Link it to check meetings",
            tone: cal && flaggedTotal > 0 ? ("warn" as const) : undefined,
            content: calendarContent,
          },
        ]
      : []),
    ...(askOn && chatContext ? [{ id: "ask", title: "Ask", summary: me ? "Ask about my day in plain words" : `Ask about ${name}'s day`, content: <AskBox context={chatContext} me={me} name={name} /> }] : []),
    ...pageCards,
    { id: "days", title: "Day by day", summary: `${dayCount}, hour by hour`, content: daysContent },
    {
      id: "usual",
      title: "Usual pattern",
      summary: strainedWindow ? `Hardest hours ${windowLabel(strainedWindow)}` : "No Recovering or Fatigued hours yet",
      content: usualContent,
    },
    ...(clockContent ? [{ id: "clock", title: "Body clock", summary: `Daily rhythm in ${your} heart rate`, content: clockContent }] : []),
    ...(Object.keys(visits).length > 0 ? [{ id: "fingerprint", title: "State map", summary: `Where ${your} hours land`, content: fingerprintContent }] : []),
    ...settingsCards,
  ];

  return (
    <div className="person">
      {banner}
      <section className="panel hero-panel">
        <div className="hero-state">
          <span className="avatar avatar-lg">{dot}</span>
          <div className="person-title">
            <p className="eyebrow">{eyebrow}</p>
            {stale && lastSeenHour != null ? (
              // An old reading leads with when it was taken. The body state then comes second.
              <>
                <h1 className="state-word state-word-old">
                  <span className="swatch swatch-lg swatch-old" />
                  Last seen {aboutHour(lastSeenHour)}
                  {likelyTired ? ", likely tired" : ""}
                </h1>
                <p className="hero-then">
                  <span className="swatch" style={{ background: currentState.color }} />
                  {currentState.label} by heart readings then
                </p>
              </>
            ) : likelyTiredNow ? (
              // A fresh reading whose predicted sleepiness is already severe leads with that, like the app. The body state comes second.
              <>
                <h1 className="state-word">
                  <span className="swatch swatch-lg swatch-warn" />
                  Likely tired
                  {current?.live && <span className="badge badge-live">Live</span>}
                </h1>
                <p className="hero-then">
                  <span className="swatch" style={{ background: currentState.color }} />
                  {currentState.label} by heart readings
                </p>
              </>
            ) : (
              <h1 className="state-word">
                <span className="swatch swatch-lg" style={{ background: currentState.color }} />
                {maybeAsleep ? maybeAsleep.label : currentState.label}
                {current?.live && <span className="badge badge-live">Live</span>}
              </h1>
            )}
            {maybeAsleep && current?.measured_state && current.measured_state !== "asleep" && (
              // The measured state stays visible: the sleeping range is loose, most of all the group's.
              <p className="hero-then">
                <span className="swatch" style={{ background: stateDef(map, current.measured_state).color }} />
                If awake: {stateDef(map, current.measured_state).label}
                {maybeAsleep.basis === "group" ? " (compared with the sample group's sleeping range, not their own)" : ""}
              </p>
            )}
            {maybeAsleep ? <p className="hero-verdict is-muted">{maybeAsleep.note}</p> : verdict && <p className={`hero-verdict is-${verdict.tone}`}>{verdict.text}</p>}
            {/* An old reading is spelled out in the panel below, so it is not said twice. */}
            {!(stale && outlook) && <p className="sub">{stateLine}</p>}
          </div>
          {(() => {
            const s = latestRow && !maybeAsleep && !stale ? sleepiness(latestRow) : null;
            return s ? <SleepRing kss={s.kss} note="Karolinska Sleepiness Scale, 1 to 9, from the three-process model. 7 or more is severe sleepiness." /> : null;
          })()}
          {action}
        </div>
        <div className="hero-grid">
          <WakeGauge clock={clock} at={stale ? lastSeen : null} unsure={maybeAsleep?.note} />
          <dl className="hero-stats">
            <div>
              <dt>Heart rate</dt>
              <dd>
                {latestHr != null ? Math.round(latestHr) : "–"}
                <small> bpm</small>
              </dd>
            </div>
            <div>
              <dt>HRV</dt>
              <dd>
                {latestHrv != null ? Math.round(latestHrv) : "–"}
                <small> ms</small>
              </dd>
            </div>
            <div>
              <dt>Last sleep</dt>
              <dd>
                {clock ? clock.sleptHours : "–"}
                <small> h</small>
              </dd>
            </div>
            <div>
              <dt>Days</dt>
              <dd>{days.length}</dd>
            </div>
          </dl>
        </div>
      </section>

      {outlook && !maybeAsleep && <OutlookPanel me={me} name={name} outlook={outlook} calendar={calendarLine} worst={worstLine} hasRisk={hasRisk} checkAlias={checkAlias} />}
      <SectionCards cards={sectionCards} initial="ring" label={me ? "More about my day" : `More about ${name}`} />
    </div>
  );
}
