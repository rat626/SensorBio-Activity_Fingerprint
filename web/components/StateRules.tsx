import { SOURCES_URL } from "@/lib/config";

/**
 * How a state is decided, in plain words. Mirrors engine/labels.py and engine/config.py;
 * the numbers and their sources are listed in engine/SOURCES.md. `withClock` adds the
 * body-clock condition, shown only when the data carries the engine's body-clock numbers.
 */
interface Props {
  withClock?: boolean;
  open?: boolean;
  /** Heart rate (bpm) that counts as Active without steps: one person's, or the group's. Leave out when the data has none. */
  hrModerate?: number | null;
  /** Whose number that is, for example "you" or "this group". */
  hrWhose?: string;
}

export default function StateRules({ withClock = false, open = false, hrModerate, hrWhose = "this group" }: Props) {
  return (
    <details className="howto rules" open={open}>
      <summary>How states are decided</summary>
      <p>
        Every state uses heart rate, HRV, steps and time awake together. Each person is compared with their own averages, not with other people.
      </p>
      <ul>
        <li>
          <strong>Asleep:</strong> the band&apos;s own sleep and wake times.
        </li>
        <li>
          <strong>Active:</strong> 1,000 or more steps in the hour, about ten minutes of brisk walking (Tudor-Locke 2018)
          {hrModerate != null ? (
            <>
              , or heart rate at or above moderate intensity (40% of heart rate reserve), so exercise without steps counts. For {hrWhose}, that is about{" "}
              {Math.round(hrModerate)} bpm or more. Source: ACSM position stand (Garber 2011), with maximum heart rate from 208 − 0.7 × age (Tanaka 2001). Assumed,
              not measured: age 25 for everyone, and resting heart rate taken from sleep.
            </>
          ) : (
            "."
          )}
        </li>
        <li>
          <strong>Strained</strong> is the test behind the next two: HRV at least half a standard deviation below the person&apos;s own average, and heart rate at
          least half a standard deviation above what their body clock and steps predict (Buchheit 2014).
        </li>
        <li>
          <strong>Fatigued:</strong> strained, and hours awake plus last night&apos;s missed sleep (against 8.16 h) have passed 15.84 hours (Van Dongen 2003)
          {withClock ? ", and the person is within six hours of their heart-rate low, the body's night" : ""}.
        </li>
        <li>
          <strong>Recovering:</strong> strained, but not Fatigued.
        </li>
        <li>
          <strong>Rested:</strong> HRV at or above, and heart rate at or below, the person&apos;s own average.
        </li>
        <li>
          States are decided for each circle of similar hours, from that circle&apos;s averages, so a single hour can sit a little outside its circle&apos;s rule.
          Circles that fit none of the rules take the state of the most similar circle.
        </li>
      </ul>
      <p>
        The <strong>sleep-only estimate</strong> shown beside the measured state is a comparison: what sleep and wake times alone would say, with no heart
        data.{" "}
        {withClock
          ? "Fatigue risk adds a body-clock term to sleep pressure (two-process model, Borbély 1982); its weight and the 1.0 line are our own choices, not published numbers. "
          : ""}
        Every threshold and its source is in the{" "}
        <a className="link" href={SOURCES_URL} target="_blank" rel="noreferrer">
          sources
        </a>
        .
      </p>
    </details>
  );
}
