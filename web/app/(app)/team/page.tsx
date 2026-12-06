"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ColorBy, { ClockNote, type ColorMode } from "@/components/ColorBy";
import Legend from "@/components/Legend";
import LiveLine from "@/components/LiveLine";
import RankList from "@/components/RankList";
import { Loading } from "@/components/Shell";
import StateMap from "@/components/StateMap";
import StateRules from "@/components/StateRules";
import TeamBoard, { readBoard } from "@/components/TeamBoard";
import { useData } from "@/lib/data";
import { useLive } from "@/lib/live";
import { clockLabel, dayLabel, dayOf, hourOf } from "@/lib/time";

type View = "board" | "map";

export default function TeamPage() {
  const router = useRouter();
  const { data, error } = useData();
  const live = useLive(data?.now ?? null);
  // The team board is the landing view. /?view=map opens straight on the state map.
  const [view, setView] = useState<View>("board");
  const [day, setDay] = useState<string | null>(null);
  const [colorBy, setColorBy] = useState<ColorMode>("state");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "map") setView("map");
  }, []);
  const pick = (v: View) => {
    setView(v);
    window.history.replaceState(null, "", v === "map" ? "/team?view=map" : "/team");
  };
  if (!data) return <Loading error={error} />;
  const { map, people, now, timeline } = data;
  const nowPeople = live.people;
  const order = [...people.map((p) => p.alias), ...nowPeople.map((p) => p.alias).filter((a) => !people.some((p) => p.alias === a))];
  const fatigued = nowPeople.filter((p) => p.state === "fatigued").length;
  const strained = nowPeople.filter((p) => p.state === "fatigued" || p.state === "recovering").length;
  const snapshotTime = `${clockLabel(now.as_of)}, ${dayLabel(dayOf(now.as_of))}`;

  const asOfDay = dayOf(now.as_of);
  const days = [...new Set(Object.values(timeline).flatMap((rows) => rows.map((r) => dayOf(r.t))))].sort();
  const boardDay = day && days.includes(day) ? day : asOfDay;

  // The tiles look ahead and back, so they are not all zero on a quiet morning.
  const read = readBoard(timeline, nowPeople);
  const heading = nowPeople.filter((p) => read.get(p.alias)?.flag).length;
  const notSeen = nowPeople.filter((p) => read.get(p.alias)?.stale).length;
  const allRows = Object.values(timeline).flat();
  const fatiguedAll = allRows.filter((r) => r.state === "fatigued").length;
  // The recorded day with the most Fatigued hours, then the most strained hours.
  const hardest = days
    .map((d) => {
      const rows = allRows.filter((r) => dayOf(r.t) === d);
      return { day: d, fatigued: rows.filter((r) => r.state === "fatigued").length, strained: rows.filter((r) => r.state === "fatigued" || r.state === "recovering").length };
    })
    .sort((a, b) => b.fatigued - a.fatigued || b.strained - a.strained)[0];

  const status = (
    <>
      {live.status === "live" && <LiveLine map={map} people={people} live={live.live} />}
      {live.status === "fallback" && (
        <p className="live-line is-fallback" role="status">
          Live band reading unavailable. Showing the snapshot from {snapshotTime}.
        </p>
      )}
    </>
  );
  const withClock = Object.values(timeline).some((rows) => rows.some((r) => r.fatigue_risk != null));
  const rules = map.labelling === "rules" && <StateRules withClock={withClock} hrModerate={map.hr_moderate} hrWhose="this group" />;

  return (
    <div className="room-wrap">
      <header className="page-head">
        <div>
          <p className="eyebrow">
            Sample team · {people.length} people · snapshot from {snapshotTime}
          </p>
          <h1>Team overview</h1>
          <p className="sub">Who is rested, who is strained and who is heading for a tired stretch, from each person&apos;s Sensor Bio band.</p>
        </div>
        <div className="view-toggle" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === "board"} className={view === "board" ? "is-active" : undefined} onClick={() => pick("board")}>
            Team board
          </button>
          <button type="button" role="tab" aria-selected={view === "map"} className={view === "map" ? "is-active" : undefined} onClick={() => pick("map")}>
            State map
          </button>
        </div>
      </header>

      <div className="kpis">
        <div className={`kpi${heading > 0 ? " is-warn" : ""}`}>
          <span className="kpi-label">Heading for a tired stretch</span>
          <span className="kpi-value">
            {heading}
            <small> of {nowPeople.length}</small>
          </span>
          <span className="kpi-note">Severe sleepiness now or likely within 3 hours</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Strained now</span>
          <span className="kpi-value">
            {strained}
            <small> of {nowPeople.length}</small>
          </span>
          <span className="kpi-note">Low HRV with a raised heart rate{fatigued > 0 ? `, ${fatigued} of them Fatigued` : ""}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Fatigued hours, last {days.length} days</span>
          <span className="kpi-value">
            {fatiguedAll}
            <small> h</small>
          </span>
          <span className="kpi-note">{hardest && hardest.fatigued > 0 ? `Most on ${dayLabel(hardest.day)}: ${hardest.fatigued} h` : "Across the whole team"}</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Not seen for 90 minutes</span>
          <span className="kpi-value">
            {notSeen}
            <small> of {nowPeople.length}</small>
          </span>
          <span className="kpi-note">Band not synced, shown as last seen</span>
        </div>
      </div>

      {view === "board" ? (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Everyone, hour by hour</h2>
              <p className="sub">
                One row per person, one column per hour, coloured by the state their body was in.{" "}
                {boardDay === asOfDay
                  ? `People expected to reach severe sleepiness soonest are at the top. This is a saved snapshot from ${snapshotTime}, not this minute.`
                  : `Showing ${dayLabel(boardDay)}, an earlier recorded day.`}
              </p>
              {status}
            </div>
            <div className="board-tools">
              <Legend map={map} withAsleep />
              <label className="board-day">
                Day
                <select value={boardDay} onChange={(e) => setDay(e.target.value)}>
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {dayLabel(d)}
                      {d === asOfDay ? " (newest)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {hardest && hardest.fatigued > 0 && hardest.day !== boardDay && (
                <button type="button" className="btn btn-small" onClick={() => setDay(hardest.day)}>
                  Show the hardest day: {dayLabel(hardest.day)}
                </button>
              )}
              {boardDay !== asOfDay && (
                <button type="button" className="btn btn-small" onClick={() => setDay(asOfDay)}>
                  Back to the newest day
                </button>
              )}
            </div>
          </div>
          <TeamBoard map={map} people={people} timeline={timeline} now={nowPeople} day={boardDay} nowHour={boardDay === asOfDay ? hourOf(now.as_of) : null} />
          <p className="footnote">Empty cells are hours with no reading, usually because the band was not worn or had not synced. Click a row to open that person.</p>
          {rules}
        </section>
      ) : (
        <div className="room">
          <section className="panel map-panel">
            <div className="panel-head">
              <div>
                <h2>Where everyone is on the state map</h2>
                <p className="sub">Snapshot as of {snapshotTime}.</p>
                {status}
              </div>
              <ColorBy map={map} mode={colorBy} onChange={setColorBy} />
            </div>
            {colorBy === "clock" ? (
              <ClockNote />
            ) : (
              <p className="map-note">
                <strong>This map is not a clock.</strong> Where a dot sits shows what the body is doing, not what time it is. For time, use the team board or
                Replay.
              </p>
            )}
            <p className="map-key">
              <strong>Key:</strong> colour is the state, a bigger circle holds more hours, a line joins circles whose hours look alike, and a lettered dot is a
              person at their newest reading.
            </p>
            <details className="howto">
              <summary>How to read this map, step by step</summary>
              <ol>
                <li>
                  <strong>A circle is a kind of hour.</strong> Every recorded hour from the whole team was grouped by how the body looked: heart rate, HRV,
                  steps and hours awake. Hours that look alike share a circle. A bigger circle holds more hours.
                </li>
                <li>
                  <strong>The colour is the state</strong> of those hours: Rested, Active, Recovering (strained: low HRV with a raised heart rate) or
                  Fatigued.
                </li>
                <li>
                  <strong>A lettered dot is a person,</strong> sitting on the circle whose numbers are closest to their latest reading. When the numbers
                  change, the dot jumps to the circle that now fits best. It can go in either direction, or straight across.
                </li>
                <li>
                  <strong>A line joins two circles that look alike.</strong> Hours awake is one of the measures, so circles from early in someone&apos;s
                  day gather on one side and long-awake circles on the other. A dot follows all of its numbers together, so it does not travel round the
                  ring in order.
                </li>
                <li>
                  <strong>The Live dot is held steady.</strong> It changes only after two readings in a row, a minute apart, agree, so one odd reading
                  does not make it jump. For example, after a walk the steps fall and heart rate settles, so the dot leaves a blue Active circle for a green
                  Rested one.
                </li>
              </ol>
              <p>Short version: look at which colour each dot is sitting on. Hover a circle to see its average numbers.</p>
            </details>
            <StateMap map={map} placements={nowPeople} order={order} colorBy={colorBy} onSelect={(a) => router.push(`/person/${encodeURIComponent(a)}`)} />
            {rules}
          </section>
          <aside className="panel side-panel">
            <h2>Hours in Fatigued today</h2>
            <p className="sub">
              {nowPeople.every((p) => p.hours_fatigued_today === 0)
                ? "Nobody has spent an hour in Fatigued today. People who are strained right now are listed first."
                : `${fatigued} of ${nowPeople.length} people are in Fatigued right now.`}
            </p>
            <RankList map={map} people={people} now={nowPeople} />
          </aside>
        </div>
      )}
    </div>
  );
}
