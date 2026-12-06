import FirstCheck from "@/components/FirstCheck";
import { HORIZON_HOURS, LIKELY_SHARE, type OutlookText } from "@/lib/outlook";

interface Props {
  me: boolean;
  name: string;
  outlook: OutlookText;
  /** The sentence about the linked calendar, and whether it names an event to act on. */
  calendar: { text: string; flagged: boolean } | null;
  /** The sentence about the hardest hours of the day. */
  worst: string | null;
  hasRisk: boolean;
  /** Sample person whose own count is added to the first check of the sleepiness model. */
  checkAlias?: string;
}

const TONE: Record<OutlookText["verdict"], string> = { asleep: "calm", clear: "calm", likely: "warn", soon: "warn", now: "alert", stale: "muted" };

/** The first thing on a person's page: what is likely next, what to do about it, and the numbers behind it. */
export default function OutlookPanel({ me, name, outlook, calendar, worst, hasRisk, checkAlias }: Props) {
  return (
    <section className={`panel outlook outlook-${TONE[outlook.verdict]}`} aria-label="What is likely next">
      <p className="eyebrow">{outlook.verdict === "stale" ? "Last seen" : "What is likely next"}{me ? "" : ` · ${name}`}</p>
      <p className="outlook-lead">{outlook.headline}</p>
      {outlook.advice && (
        <p className="outlook-do">
          <strong>What to do:</strong> {outlook.advice}
        </p>
      )}
      {calendar?.flagged && (
        <p className="outlook-cal">
          <strong>Calendar:</strong> {calendar.text}{" "}
          <a className="link" href="#calendar">
            See the events
          </a>
        </p>
      )}
      <details className="howto fineprint">
        <summary>Why</summary>
        <ul className="outlook-points">
          {outlook.evidence.map((line) => (
            <li key={line}>{line}</li>
          ))}
          {calendar && !calendar.flagged && (
            <li>
              <strong>Calendar:</strong> {calendar.text}{" "}
              <a className="link" href="#calendar">
                Go to calendar
              </a>
            </li>
          )}
          {worst && (
            <li>
              <strong>Hardest hours:</strong> {worst}
            </li>
          )}
        </ul>
        {outlook.verdict !== "asleep" && outlook.verdict !== "stale" && (
          <p>
          A pattern in past hours{hasRisk ? " and a published sleepiness model carried forward" : ""}. It is not a promise of what will happen and not medical advice. &quot;Past hours&quot; are hours in
          the same state, counted only when the next {HORIZON_HOURS} hours were recorded. A tired hour is one labelled Fatigued
          {hasRisk ? " or with predicted sleepiness of 7 or more on the 9-point Karolinska Sleepiness Scale (severe sleepiness)" : ""}.
          {hasRisk
            ? " Predicted sleepiness comes from the three-process model of alertness (Åkerstedt, Folkard and Portin 2004; Ingre and others 2014) with its published default settings and this person's real sleep and wake times. It is a group-average model, not a measurement."
            : ""}{" "}
          A tired stretch is called likely when it followed in at least {Math.round(LIKELY_SHARE * 100)}% of past hours at this time of day
          {hasRisk ? ", or when the model reaches 7" : ""}. The {HORIZON_HOURS} hour look-ahead, the {Math.round(LIKELY_SHARE * 100)}% line and the split of the day into
          morning, afternoon, evening and night are our own settings, not published numbers.
          </p>
        )}
        {hasRisk && outlook.verdict !== "asleep" && <FirstCheck alias={checkAlias} who={me ? "you" : name} />}
      </details>
    </section>
  );
}
