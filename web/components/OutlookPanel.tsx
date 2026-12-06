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
}

const TONE: Record<OutlookText["verdict"], string> = { asleep: "calm", clear: "calm", likely: "warn", soon: "warn", now: "alert" };

/** The first thing on a person's page: what is likely next, what to do about it, and the numbers behind it. */
export default function OutlookPanel({ me, name, outlook, calendar, worst, hasRisk }: Props) {
  return (
    <section className={`panel outlook outlook-${TONE[outlook.verdict]}`} aria-label="What is likely next">
      <p className="eyebrow">What is likely next{me ? "" : ` for ${name}`}</p>
      <p className="outlook-lead">{outlook.headline}</p>
      {outlook.advice && (
        <p className="outlook-do">
          <strong>What to do:</strong> {outlook.advice}
        </p>
      )}
      <ul className="outlook-points">
        {outlook.evidence.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {calendar && (
          <li className={calendar.flagged ? "is-flagged" : undefined}>
            <strong>Calendar:</strong> {calendar.text}{" "}
            <a className="link" href="#calendar">
              {calendar.flagged ? "See the events" : "Go to calendar"}
            </a>
          </li>
        )}
        {worst && (
          <li>
            <strong>Hardest hours:</strong> {worst}
          </li>
        )}
      </ul>
      {outlook.verdict !== "asleep" && (
        <p className="footnote">
          A pattern in past hours{hasRisk ? " and a formula carried forward" : ""}, not a prediction and not medical advice. &quot;Past hours&quot; are hours in the same state,
          counted only when the next {HORIZON_HOURS} hours were recorded. A tired hour is one labelled Fatigued{hasRisk ? " or with fatigue risk above 1.0" : ""}. A tired
          stretch is called likely when it followed in at least {Math.round(LIKELY_SHARE * 100)}% of past hours at this time of day
          {hasRisk ? ", or when the formula passes 1.0" : ""}. The {HORIZON_HOURS} hour look-ahead, the {Math.round(LIKELY_SHARE * 100)}% line{hasRisk ? ", the 1.0 risk line" : ""} and
          the split of the day into morning, afternoon, evening and night are our own settings, not published numbers.
        </p>
      )}
    </section>
  );
}
