"use client";

import { useRouter } from "next/navigation";
import Legend from "@/components/Legend";
import RankList from "@/components/RankList";
import { Loading } from "@/components/Shell";
import StateMap from "@/components/StateMap";
import { useData } from "@/lib/data";
import { ageLabel, useLive } from "@/lib/live";
import { personLabel } from "@/lib/states";
import { clockLabel, dayLabel, dayOf } from "@/lib/time";

export default function RoomPage() {
  const router = useRouter();
  const { data, error } = useData();
  const live = useLive(data?.now ?? null);
  if (!data) return <Loading error={error} />;
  const { map, people, now } = data;
  const nowPeople = live.people;
  const order = [...people.map((p) => p.alias), ...nowPeople.map((p) => p.alias).filter((a) => !people.some((p) => p.alias === a))];
  const fatigued = nowPeople.filter((p) => p.state === "fatigued").length;
  const snapshotTime = `${clockLabel(now.as_of)}, ${dayLabel(dayOf(now.as_of))}`;

  return (
    <div className="room">
      <section className="panel map-panel">
        <div className="panel-head">
          <div>
            <h1>Room</h1>
            <p className="sub">
              Each circle is a body state. Each lettered dot is a participant, on the circle they are in now. Snapshot as of{" "}
              {snapshotTime}.
            </p>
            {live.status === "live" && (
              <p className="live-line" role="status">
                <span className="live-beacon" aria-hidden="true" />
                {live.live.map((p) => `${personLabel(people, p.alias, p.label)} is live from the band, reading ${ageLabel(p.reading_age_minutes)}`).join(". ")}.
              </p>
            )}
            {live.status === "fallback" && (
              <p className="live-line is-fallback" role="status">
                Live band reading unavailable. Showing the snapshot from {snapshotTime}.
              </p>
            )}
          </div>
          <Legend map={map} />
        </div>
        <StateMap map={map} placements={nowPeople} order={order} onSelect={(a) => router.push(`/person/${encodeURIComponent(a)}`)} />
        {map.labelling === "rules" && <p className="footnote">States are assigned by rules on each circle&apos;s average heart rate, HRV, steps and hours awake.</p>}
      </section>
      <aside className="panel side-panel">
        <h2>Hours in Fatigued today</h2>
        <p className="sub">
          {nowPeople.every((p) => p.hours_fatigued_today === 0)
            ? "Nobody has spent an hour in Fatigued today. People under the most load right now are listed first."
            : `${fatigued} of ${nowPeople.length} people are in Fatigued right now.`}
        </p>
        <RankList map={map} people={people} now={nowPeople} />
      </aside>
    </div>
  );
}
