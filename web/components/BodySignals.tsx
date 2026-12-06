"use client";

import type { Signal, SignalRule, SignalsData, SignalStatus } from "@/lib/signals";

const STATUS: Record<SignalStatus, { label: string; cls: string }> = {
  flag: { label: "Worth checking", cls: "is-flag" },
  clear: { label: "Nothing to flag", cls: "is-clear" },
  collecting: { label: "Still collecting", cls: "is-collecting" },
  unavailable: { label: "Not available", cls: "is-unavailable" },
};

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

function Card({ signal, rule }: { signal: Signal; rule: SignalRule | undefined }) {
  const st = STATUS[signal.status] ?? STATUS.unavailable;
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
      {signal.status === "flag" && rule && (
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
}

/**
 * Signals worth checking, from fixed published rules. Every sentence on a card is the engine's
 * own (signals.json): this component only lays them out.
 */
export default function BodySignals({ data, signals, note, empty }: Props) {
  const rules = new Map(data.rules.map((r) => [r.id, r]));
  const cards = signals ? [...signals].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) : [];
  const flagged = cards.filter((s) => s.status === "flag").length;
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
        </div>
      </div>
      <p className="signal-urgent" role="note">
        <strong>Urgent:</strong> {data.urgent}
      </p>
      {signals ? (
        <div className="signal-grid">
          {cards.map((s) => (
            <Card key={s.rule} signal={s} rule={rules.get(s.rule)} />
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
