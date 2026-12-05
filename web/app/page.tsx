"use client";

import { useRouter } from "next/navigation";
import Legend from "@/components/Legend";
import RankList from "@/components/RankList";
import { Loading } from "@/components/Shell";
import StateMap from "@/components/StateMap";
import { useData } from "@/lib/data";
import { clockLabel, dayLabel, dayOf } from "@/lib/time";

export default function RoomPage() {
  const router = useRouter();
  const { data, error } = useData();
  if (!data) return <Loading error={error} />;
  const { map, people, now } = data;
  const order = people.map((p) => p.alias);
  const fatigued = now.people.filter((p) => p.state === "fatigued").length;

  return (
    <div className="room">
      <section className="panel map-panel">
        <div className="panel-head">
          <div>
            <h1>Room</h1>
            <p className="sub">
              Each circle is a body state. Each lettered dot is a participant, on the circle they are in now. Snapshot as of{" "}
              {clockLabel(now.as_of)}, {dayLabel(dayOf(now.as_of))}.
            </p>
          </div>
          <Legend map={map} />
        </div>
        <StateMap map={map} placements={now.people} order={order} onSelect={(a) => router.push(`/person/${encodeURIComponent(a)}`)} />
      </section>
      <aside className="panel side-panel">
        <h2>Hours in Fatigued today</h2>
        <p className="sub">
          {fatigued} of {now.people.length} people are in Fatigued right now.
        </p>
        <RankList map={map} people={people} now={now.people} />
      </aside>
    </div>
  );
}
