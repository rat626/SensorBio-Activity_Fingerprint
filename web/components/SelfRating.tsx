"use client";

import { useState } from "react";
import { kssText } from "@/lib/circadian";
import { compareRatings, fill } from "@/lib/rating";
import { useRatings } from "@/lib/ratingStore";
import type { SelfRatingSpec } from "@/lib/signals";
import { dayLabel, dayOf, hourLabel, hourOf } from "@/lib/time";

interface Props {
  spec: SelfRatingSpec;
  /** Whose page this is: an alias, or "me" for a linked band. */
  who: string;
  /** Start of the hour the prediction is for (the newest reading's hour). */
  hour: string | null;
  /** The model's predicted sleepiness for that hour, or null when there is none. */
  predicted: number | null;
  /** Said under the question, for example that the prediction belongs to a sample person. */
  note?: string;
}

/**
 * One tap on the 9-point Karolinska Sleepiness Scale, kept next to the model's prediction for
 * the same hour. Every sentence about the comparison is the engine's own (signals.json).
 */
export default function SelfRating({ spec, who, hour, predicted, note }: Props) {
  const ratings = useRatings();
  const [just, setJust] = useState<number | null>(null);
  const mine = ratings.all.filter((r) => r.who === who);
  const cmp = compareRatings(mine, spec.min_pairs, spec.close_points);
  const label = (v: number) => spec.scale.find((s) => s.value === v)?.label ?? "";
  const tap = (value: number) => {
    if (!hour) return;
    ratings.add({ who, t: new Date().toISOString(), hour, felt: value, predicted });
    setJust(value);
  };
  return (
    <section className="panel rating" id="rating" aria-label="How sleepy do you feel">
      <p className="eyebrow">Check the prediction</p>
      <h2>{spec.question}</h2>
      <p className="sub">
        One tap. Your answer is kept next to what the model predicted for the same hour
        {predicted != null ? ` (${kssText(predicted)} of 9 for ${hour ? hourLabel(hourOf(hour)) : "this hour"})` : " (no prediction for this hour yet)"}, so you can see how well
        a group-average model fits you.{note ? ` ${note}` : ""}
      </p>
      <div className="rating-row" role="group" aria-label={spec.question}>
        {spec.scale.map((s) => (
          <button key={s.value} type="button" className={`rating-btn${just === s.value ? " is-picked" : ""}`} onClick={() => tap(s.value)} disabled={!hour} title={s.label} aria-label={`${s.value}: ${s.label}`}>
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </button>
        ))}
      </div>
      {just != null && (
        <p className="rating-saved" role="status">
          Saved: you felt {just} ({label(just)}){predicted != null ? `, against a predicted ${kssText(predicted)}.` : ". There was no prediction to compare it with."}
        </p>
      )}

      <h3 className="rating-title">{spec.title}</h3>
      {mine.length === 0 ? (
        <p className="sub">No ratings yet.</p>
      ) : (
        <>
          <p className="rating-summary">
            {cmp.ready
              ? fill(spec.summary, { n: cmp.pairs, direction: cmp.direction ?? "the same", gap: (cmp.mean_gap ?? 0).toFixed(1), close: cmp.close ?? 0 })
              : fill(spec.collecting, { need: cmp.need, have: cmp.pairs })}
          </p>
          <ul className="rating-list">
            {[...mine]
              .reverse()
              .slice(0, 6)
              .map((r) => (
                <li key={r.t}>
                  <span className="rating-when">
                    {dayLabel(dayOf(r.hour))}, {hourLabel(hourOf(r.hour))}
                  </span>
                  <span>
                    Felt <strong>{r.felt}</strong>
                  </span>
                  <span>{r.predicted != null ? `Predicted ${kssText(r.predicted)}` : "No prediction"}</span>
                  <span className="rating-gap">{r.predicted != null ? `${r.felt - r.predicted > 0 ? "+" : ""}${(r.felt - r.predicted).toFixed(1)}` : ""}</span>
                </li>
              ))}
          </ul>
          <button type="button" className="btn btn-small" onClick={() => (ratings.clear(who), setJust(null))}>
            Clear my ratings
          </button>
        </>
      )}
      <p className="footnote">
        {spec.caveat}
        {spec.source ? ` ${spec.source}` : ""}
      </p>
    </section>
  );
}
