import { ageLabel } from "@/lib/live";
import { effectiveNote } from "@/lib/outlook";
import { personLabel, stateDef } from "@/lib/states";
import type { MapData, NowPerson, Person } from "@/lib/types";

const timeOf = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** The numbers a live reading was placed by, so a move on the map can be explained. */
export function liveNumbers(p: NowPerson, withAwake = true): string[] {
  const out: string[] = [];
  if (p.hr != null) out.push(`heart rate ${Math.round(p.hr)} bpm`);
  if (p.rmssd != null) out.push(`HRV ${Math.round(p.rmssd)} ms`);
  if (p.steps != null) out.push(`${Math.round(p.steps).toLocaleString("en-US")} steps in the last hour`);
  if (withAwake && p.hours_awake != null) {
    const h1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
    out.push(
      p.effective_awake != null && p.sleep_hours != null
        ? `awake ${h1(p.hours_awake)} h after ${h1(p.sleep_hours)} h of sleep, which counts as ${h1(p.effective_awake)} h with missed sleep added (the Fatigued rule compares this with 15.84 h)`
        : `awake ${h1(p.hours_awake)} h`,
    );
  }
  return out;
}

/** One block per live wearer: state, age of the reading, the numbers behind it and the last change. */
export default function LiveLine({ map, people, live }: { map: MapData; people: Person[]; live: NowPerson[] }) {
  return (
    <>
      {live.map((p) => {
        const maybeAsleep = p.possibly_asleep;
        const numbers = liveNumbers(p, !maybeAsleep);
        const label = (key: string) => stateDef(map, key).label;
        const h1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
        return (
          <div className="live-line" role="status" key={p.alias}>
            <p>
              <span className="live-beacon" aria-hidden="true" />
              <strong>
                {personLabel(people, p.alias, p.label)} is {maybeAsleep ? maybeAsleep.label.toLowerCase() : label(p.state)}
              </strong>
              , live from the band, reading {ageLabel(p.reading_age_minutes)}.
              {!maybeAsleep && p.moved_from && p.moved_at ? ` Changed from ${label(p.moved_from)} to ${label(p.state)} at ${timeOf(p.moved_at)}.` : ""}
            </p>
            {maybeAsleep && (
              <p className="live-why">
                {p.measured_state && p.measured_state !== "asleep" ? (
                  <>
                    <strong>If awake: {label(p.measured_state)}</strong>, by the heart numbers.{" "}
                  </>
                ) : null}
                {maybeAsleep.note}
                {maybeAsleep.basis === "group" ? " The sleeping heart rate range used is the sample group's, because this wearer has none of their own yet." : ""}
              </p>
            )}
            {numbers.length > 0 && (
              <p className="live-why">
                Newest numbers: {numbers.join(", ")}.{maybeAsleep || p.pending_state ? "" : " The dot sits on the circle whose averages are closest to these."}
                {maybeAsleep && p.hours_awake != null && (
                  <span className="is-unsure" title={maybeAsleep.note}>
                    {" "}
                    Counted as awake {h1(p.hours_awake)} h, not reliable for this reading.
                  </span>
                )}
              </p>
            )}
            {!maybeAsleep && effectiveNote(p.state, p.effective_awake) && <p className="live-why">{effectiveNote(p.state, p.effective_awake)}</p>}
            {p.follow === "auto" && (
              <p className="live-why">This row follows whichever band synced most recently, so it can be a different wearer from one reading to the next.</p>
            )}
            {p.pending_state && (
              <p className="live-why">
                These point to {label(p.pending_state)}. The dot moves if the next reading agrees, so one odd reading does not make it jump.
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}
