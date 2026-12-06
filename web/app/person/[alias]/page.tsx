"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import CalendarImport from "@/components/CalendarImport";
import DayStrip, { disagrees, type StripEvent } from "@/components/DayStrip";
import Legend from "@/components/Legend";
import { Loading } from "@/components/Shell";
import StateMap from "@/components/StateMap";
import { useData } from "@/lib/data";
import { ageLabel, useLive } from "@/lib/live";
import { useCalendar } from "@/lib/calendarStore";
import { assignLanes, expandEvents, fatiguedHours } from "@/lib/ics";
import { dotText, fingerprintSentence, personLabel, stateDef, usualStates } from "@/lib/states";
import { addDays, dayLabel, dayOf, hourLabel, hourOf, minutesLabel } from "@/lib/time";
import type { TimelineRow } from "@/lib/types";

export default function PersonPage() {
  const params = useParams<{ alias: string }>();
  const alias = decodeURIComponent(params.alias);
  const { data, error } = useData();
  const live = useLive(data?.now ?? null);
  const [day, setDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  const allRows = useMemo(() => data?.timeline[alias] ?? [], [data, alias]);
  const days = useMemo(() => {
    const set = new Set<string>(allRows.map((r) => dayOf(r.t)));
    return [...set].sort();
  }, [allRows]);
  const cal = useCalendar();
  const asOfDay = data ? dayOf(data.now.as_of) : null;
  const person = data?.people.find((p) => p.alias === alias);
  const usual = useMemo(() => usualStates(person, allRows), [person, allRows]);
  // Calendar events from the first recorded day to two weeks past the snapshot.
  const occurrences = useMemo(() => {
    if (!cal || !asOfDay) return [];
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
  const stripEvents: StripEvent[] = useMemo(() => {
    const todays = occurrences.filter((o) => o.day === activeDay);
    const timed = todays.filter((o) => !o.allDay);
    const lanes = assignLanes(timed);
    return [
      ...todays.filter((o) => o.allDay).map((occ) => ({ occ, lane: 0, flaggedHours: [] })),
      ...timed.map((occ, i) => ({ occ, lane: lanes[i], flaggedHours: fatiguedHours(occ, usual) })),
    ];
  }, [occurrences, activeDay, usual]);
  const flaggedTotal = useMemo(() => occurrences.filter((o) => fatiguedHours(o, usual).length > 0).length, [occurrences, usual]);

  const rows = useMemo(() => {
    const byHour: (TimelineRow | undefined)[] = Array(24).fill(undefined);
    for (const r of allRows) if (dayOf(r.t) === activeDay) byHour[hourOf(r.t)] = r;
    return byHour;
  }, [allRows, activeDay]);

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

  if (!data) return <Loading error={error} />;
  const { map, now } = data;
  const current = live.people.find((p) => p.alias === alias);
  if (!person && allRows.length === 0 && !current) {
    return (
      <section className="panel">
        <h1>Person</h1>
        <p className="sub">
          There is no participant with the alias {alias}. <Link href="/person" className="link">See everyone</Link>.
        </p>
      </section>
    );
  }

  const latestRow = allRows[allRows.length - 1];
  const currentState = stateDef(map, current?.state ?? latestRow?.state);

  const lastHour = rows.reduce((acc, r, h) => (r ? h : acc), -1);
  const selected = picked != null && rows[picked] ? picked : lastHour >= 0 ? lastHour : null;
  const sel = selected != null ? rows[selected] : undefined;

  const present = rows.filter((r): r is TimelineRow => !!r);
  const tally = [...map.states.map((s) => s.key), "asleep"].map((key) => ({
    def: stateDef(map, key),
    hours: present.filter((r) => r.state === key).length,
  }));
  const nDisagree = present.filter((r) => disagrees(r)).length;
  const isToday = activeDay === dayOf(now.as_of);

  return (
    <div className="person">
      <section className="panel person-head">
        <span className="avatar avatar-lg">{dotText(alias)}</span>
        <div className="person-title">
          <p className="eyebrow">{personLabel(data.people, alias, current?.label)}</p>
          <h1 className="state-word">
            <span className="swatch swatch-lg" style={{ background: currentState.color }} />
            {currentState.label}
            {current?.live && <span className="badge badge-live">Live</span>}
          </h1>
          <p className="sub">
            {current?.live
              ? `Live from the band, reading ${ageLabel(current.reading_age_minutes)}. Placed with the group's averages, so treat it as approximate.`
              : (current?.reading_age_minutes ?? 0) >= 90
                ? `From their newest reading, ${Math.round((current?.reading_age_minutes ?? 0) / 60)} h before the snapshot.`
                : "Current state on the map."}
          </p>
        </div>
        <Link href="/" className="btn">
          Back to Room
        </Link>
      </section>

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

        <DayStrip map={map} rows={rows} selected={selected} onSelect={setPicked} events={stripEvents} forecast={isForecast ? usual : null} />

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
                <div>
                  <dt>Sleep-only estimate</dt>
                  <dd>
                    {sel.sleep_only_state ? stateDef(map, sel.sleep_only_state).label : "None"}
                    {disagrees(sel) ? " (disagrees)" : ""}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="sub">{isForecast ? "No readings for this day yet. The strip shows this person's usual state at each hour." : "No readings for this day yet."}</p>
          )}
        </div>
      </section>

      {Object.keys(visits).length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>{personLabel(data.people, alias, current?.label)}&apos;s fingerprint</h2>
              <p className="lead">{fingerprintSentence(personLabel(data.people, alias, current?.label), allRows, map)}</p>
              <p className="sub">
                This is the team&apos;s state map with only this person&apos;s circles lit up. A bigger circle means more of their hours were spent there, over{" "}
                {days.length} recorded {days.length === 1 ? "day" : "days"}. Faded circles are states other people reach but this person has not.
                {dayPath.length > 1 && activeDay ? ` The dotted line is their path through ${dayLabel(activeDay)}, ending at the dot.` : ""}
              </p>
            </div>
            <Legend map={map} />
          </div>
          <StateMap
            map={map}
            visits={visits}
            trail={dayPath}
            noShelf
            order={[alias]}
            placements={dayPath.length ? [{ alias, node: dayPath[dayPath.length - 1], state: map.nodes.find((n) => n.id === dayPath[dayPath.length - 1])?.state ?? "rested" }] : []}
          />
          <p className="footnote">
            {person?.scaled_by === "group"
              ? "This person has under a day of data, so their readings are compared with the team's averages for now."
              : "Readings are compared with this person's own averages, so the same heart rate can land two people on different circles."}
          </p>
        </section>
      )}

      <section className="panel">
        <h2>Calendar</h2>
        <p className="sub">
          Events are checked against the hours this person is usually Fatigued. This is a rough forecast from a few days of data, not a prediction.
        </p>
        <CalendarImport
          summary={cal ? `${occurrences.length} ${occurrences.length === 1 ? "event" : "events"} in range, ${flaggedTotal} in usually Fatigued hours` : null}
        />
        {cal && (
          <>
            <h3 className="cal-day">{activeDay ? dayLabel(activeDay) : ""}</h3>
            {stripEvents.length === 0 ? (
              <p className="sub">No events on this day. Pick another day above.</p>
            ) : (
              <ul className="event-list">
                {stripEvents.map((e) => (
                  <li key={e.occ.id} className={e.flaggedHours.length ? "is-flagged" : undefined}>
                    <span className="event-time">{e.occ.allDay ? "All day" : `${minutesLabel(e.occ.startMin)} to ${minutesLabel(e.occ.endMin)}`}</span>
                    <span className="event-name">{e.occ.summary}</span>
                    <span className="event-verdict">
                      {e.flaggedHours.length > 0 ? (
                        <>
                          <span className="event-flag" aria-hidden="true">!</span>
                          Usually Fatigued at {e.flaggedHours.map((h) => hourLabel(h, true)).join(", ")}
                        </>
                      ) : e.occ.allDay ? (
                        "Not checked"
                      ) : (
                        "No clash with usual Fatigued hours"
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {!isForecast && (
      <section className="panel">
        <h2>Hours in each state{activeDay ? `, ${dayLabel(activeDay)}` : ""}</h2>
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
      </section>
      )}
    </div>
  );
}
