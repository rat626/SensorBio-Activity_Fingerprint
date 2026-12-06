import { SOURCES_URL } from "@/lib/config";
import { CRITICAL_WAKE_HOURS, SLEEP_NEED_HOURS, type WakeClock } from "@/lib/insights";

const SCALE = 20; // hours shown on the bar
const h1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");

/**
 * Time awake plus last night's missed sleep, on a bar with the 15.84 hour mark from
 * Van Dongen et al. 2003. This is the same sum the Fatigued rule uses.
 */
export default function WakeGauge({ clock, at, unsure }: { clock: WakeClock | null; at?: string | null; /** Why this number cannot be trusted for the newest reading; greys the gauge. */ unsure?: string }) {
  const cls = unsure ? "gauge is-unsure" : "gauge";
  const title = at ? `Time awake at ${at}` : "Time awake";
  if (!clock) {
    return (
      <div className={cls} title={unsure}>
        <p className="gauge-title">{title}</p>
        <p className="gauge-empty">No full night of sleep was recorded in the last day, so time awake is unknown.</p>
      </div>
    );
  }
  const awakePct = Math.min(100, (clock.hoursAwake / SCALE) * 100);
  const shortPct = Math.min(100 - awakePct, (clock.shortfall / SCALE) * 100);
  const past = clock.effective >= CRITICAL_WAKE_HOURS;
  const left = CRITICAL_WAKE_HOURS - clock.effective;
  return (
    <div className={cls} title={unsure}>
      <p className="gauge-title">{title}</p>
      <p className="gauge-value">
        {clock.asleep ? (
          "Asleep"
        ) : (
          <>
            {clock.hoursAwake}
            <small> h awake</small>
          </>
        )}
      </p>
      <div
        className="gauge-bar"
        role="img"
        aria-label={`${clock.hoursAwake} hours awake plus ${h1(clock.shortfall)} hours of missed sleep, against a mark at ${CRITICAL_WAKE_HOURS} hours`}
      >
        <span className={`gauge-fill${past ? " is-past" : ""}`} style={{ width: `${awakePct}%` }} />
        <span className="gauge-short" style={{ left: `${awakePct}%`, width: `${shortPct}%` }} />
        <span className="gauge-mark" style={{ left: `${(CRITICAL_WAKE_HOURS / SCALE) * 100}%` }}>
          <span title="15.84 hours, from Van Dongen 2003">16 h</span>
        </span>
      </div>
      <p className="gauge-note">
        {clock.asleep
          ? `Asleep at the newest reading. The last full sleep was ${clock.sleptHours} h.`
          : `Slept ${clock.sleptHours} h${clock.shortfall > 0 ? `, ${h1(clock.shortfall)} h short (hatched)` : ""}. ${
              past ? `Past the 16 h mark${at ? " then" : ""}` : `About ${h1(left)} h before the 16 h mark`
            }, where attention lapses begin.`}{" "}
        <a className="link" href={SOURCES_URL} target="_blank" rel="noreferrer" title={`${CRITICAL_WAKE_HOURS} hours awake, counting sleep missed against a ${SLEEP_NEED_HOURS} h need. From lab studies of sustained wakefulness.`}>
          Van Dongen 2003
        </a>
      </p>
    </div>
  );
}
