"use client";

import { useDismissals } from "@/lib/dismissStore";
import type { HourChecked, Signal, SignalRule, SignalsData, SignalStatus } from "@/lib/signals";
import { dayLabel, dayOf, hourLabel, hourOf } from "@/lib/time";

const STATUS: Record<SignalStatus, { label: string; cls: string }> = {
  flag: { label: "Worth checking", cls: "is-flag" },
  clear: { label: "Nothing to flag", cls: "is-clear" },
  collecting: { label: "Still collecting", cls: "is-collecting" },
  unavailable: { label: "Not available", cls: "is-unavailable" },
};

const DISMISSED = { label: "Dismissed", cls: "is-dismissed" };

// Flags first, then what is still being learned, then the quiet cards.
const ORDER: SignalStatus[] = ["flag", "collecting", "clear", "unavailable"];

function Progress({ have, need }: { have: number; need: number }) {
  const share = Math.max(0, Math.min(1, need > 0 ? have / need : 0));
  return (
    <div className="collect" role="img" aria-label={`${have} of ${need} collected`}>
      <span className="collect-bar">
        <span style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      <span className="collect-count">
        {have} of {need}
      </span>
    </div>
  );
}

/** The hours the rule looked at, with the engine's own reason for counting each one or leaving it out. */
function HoursChecked({ hours, open }: { hours: HourChecked[]; open: boolean }) {
  return (
    <details className="signal-hours" open={open}>
      <summary>Hours we checked ({hours.length})</summary>
      <ul>
        {hours.map((h) => (
          <li key={h.t} className={h.exercise_likely ? "is-out" : "is-in"}>
            <p className="signal-hour-head">
              <strong>
                {dayLabel(dayOf(h.t))}, {hourLabel(hourOf(h.t))}
              </strong>
              <span>
                {h.hr} bpm, {h.steps} {h.steps === 1 ? "step" : "steps"}
              </span>
              <span className="signal-hour-tag">{h.exercise_likely ? "Not counted" : "Counted"}</span>
            </p>
            <p className="signal-hour-reason">{h.reason}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

interface CardProps {
  signal: Signal;
  rule: SignalRule | undefined;
  /** True when the person dismissed this flagged event. */
  dismissed: boolean;
  /** Dismiss or undo, or undefined when this card cannot be dismissed. */
  onDismiss?: (on: boolean) => void;
}

function Card({ signal, rule, dismissed, onDismiss }: CardProps) {
  const st = dismissed ? DISMISSED : (STATUS[signal.status] ?? STATUS.unavailable);
  const open = signal.status === "flag" && !dismissed;
  return (
    <article className={`signal-card ${st.cls}`}>
      <header>
        <h3>{rule?.title ?? signal.rule}</h3>
        <span className={`signal-pill ${st.cls}`}>{st.label}</span>
      </header>
      <p className="signal-headline">{signal.headline}</p>
      {signal.status === "collecting" && signal.have != null && signal.need != null && <Progress have={signal.have} need={signal.need} />}
      {signal.detail && <p className="signal-detail">{signal.detail}</p>}
      {signal.context && <p className="signal-detail">{signal.context}</p>}
      {dismissed && rule?.dismiss && (
        <p className="signal-dismissed" role="status">
          <span>{rule.dismiss.done}</span>
          <button type="button" className="signal-undo" onClick={() => onDismiss?.(false)}>
            Undo
          </button>
        </p>
      )}
      {signal.hours_checked && signal.hours_checked.length > 0 && <HoursChecked hours={signal.hours_checked} open={open} />}
      {open && rule?.dismiss && onDismiss && (
        <div className="signal-actions">
          <button type="button" className="signal-dismiss" onClick={() => onDismiss(true)}>
            {rule.dismiss.label}
          </button>
          <span>One tap clears this alert. The reading stays in the record, and a new one will flag again.</span>
        </div>
      )}
      {open && rule && (
        <dl className="signal-advice">
          <div>
            <dt>What it may mean</dt>
            <dd>{rule.may_mean}</dd>
          </div>
          <div>
            <dt>What to do</dt>
            <dd>{rule.what_to_do}</dd>
          </div>
        </dl>
      )}
      {rule && (
        <details className="signal-why">
          <summary>Why</summary>
          <dl>
            <div>
              <dt>The rule</dt>
              <dd>{rule.rule}</dd>
            </div>
            <div>
              <dt>What it needs</dt>
              <dd>{rule.needs}</dd>
            </div>
            <div>
              <dt>The evidence</dt>
              <dd>{rule.evidence}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>
                {rule.source_url ? (
                  <a className="link" href={rule.source_url} target="_blank" rel="noreferrer">
                    {rule.source}
                  </a>
                ) : (
                  rule.source
                )}
              </dd>
            </div>
            {rule.our_choices.length > 0 && (
              <div>
                <dt>Our own choices, not published numbers</dt>
                <dd>
                  <ul>
                    {rule.our_choices.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
          </dl>
        </details>
      )}
    </article>
  );
}

interface Props {
  data: SignalsData;
  /** This person's cards, or null when none have been worked out for them yet. */
  signals: Signal[] | null;
  /** Said above the cards, for example whose they are. */
  note?: string;
  /** Said in place of the cards when there are none. */
  empty?: string;
  /** Whose cards these are (the alias). With it, a flagged card can be dismissed in one tap. */
  who?: string;
}

/**
 * Signals worth checking, from fixed published rules. Every sentence on a card is the engine's
 * own (signals.json): this component only lays them out.
 */
export default function BodySignals({ data, signals, note, empty, who }: Props) {
  const dismissals = useDismissals();
  const rules = new Map(data.rules.map((r) => [r.id, r]));
  // Only a flagged card whose rule offers a dismissal, and that carries the event's key, can be dismissed.
  const canDismiss = (s: Signal) => !!who && s.status === "flag" && !!s.flag_key && !!rules.get(s.rule)?.dismiss;
  const isDismissed = (s: Signal) => canDismiss(s) && dismissals.has(who!, s.flag_key!);
  // A dismissed card moves down with the quiet ones.
  const rank = (s: Signal) => (isDismissed(s) ? ORDER.indexOf("clear") : ORDER.indexOf(s.status));
  const cards = signals ? [...signals].sort((a, b) => rank(a) - rank(b)) : [];
  const dismissedCount = cards.filter(isDismissed).length;
  const flagged = cards.filter((s) => s.status === "flag").length - dismissedCount;
  const collecting = cards.filter((s) => s.status === "collecting").length;
  return (
    <section className="panel signals" id="signals" aria-label="Body signals">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Body signals</p>
          <h2>
            {signals
              ? flagged > 0
                ? `${flagged} ${flagged === 1 ? "signal is" : "signals are"} worth checking`
                : collecting > 0
                  ? `Nothing flagged so far, ${collecting} still collecting`
                  : "Nothing to flag right now"
              : "Not worked out yet"}
          </h2>
          <p className="sub">{data.disclaimer}</p>
          {note && <p className="sub">{note}</p>}
          {dismissedCount > 0 && (
            <p className="sub">
              {dismissedCount} dismissed by you and not counted here. {dismissedCount === 1 ? "It is" : "They are"} still shown below, with an Undo.
            </p>
          )}
        </div>
      </div>
      <p className="signal-urgent" role="note">
        <strong>Urgent:</strong> {data.urgent}
      </p>
      {signals ? (
        <div className="signal-grid">
          {cards.map((s) => (
            <Card
              key={s.rule}
              signal={s}
              rule={rules.get(s.rule)}
              dismissed={isDismissed(s)}
              onDismiss={canDismiss(s) ? (on) => dismissals.set(who!, s.flag_key!, on) : undefined}
            />
          ))}
        </div>
      ) : (
        <p className="signal-empty">{empty}</p>
      )}
      {data.not_available.length > 0 && (
        <details className="howto signal-cannot">
          <summary>What we cannot check</summary>
          <ul>
            {data.not_available.map((n) => (
              <li key={n.signal}>
                <strong>{n.signal}.</strong> {n.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
