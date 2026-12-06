// "How sleepy do you feel right now?": a one-tap self-rating on the Karolinska Sleepiness
// Scale (1 to 9), kept beside the model's prediction for the same hour so a person can see
// how the group-average model compares with how they felt.
//
// The question, the nine labels, the sentences and the two settings (min_pairs, close_points)
// come from the engine's signals.json (self_rating). compareRatings is the same arithmetic as
// engine/signals.py compare_ratings. It is a first check on a handful of ratings, never a
// validation, and the page always says so.
//
// Where ratings are kept: the signed-in person's private account record, or this browser
// when signed out. Never in an address, a log or the repository.

/** Kept small: the account copy lives in private account metadata, which has a size limit. */
export const RATINGS_MAX = 30;

export interface Rating {
  /** Whose page the rating was given on (an alias, or "me" for a linked band). */
  who: string;
  /** Time of the tap, ISO 8601. */
  t: string;
  /** Start of the hour the prediction is for, in the timeline's own format. */
  hour: string;
  /** 1 to 9. */
  felt: number;
  /** The model's predicted sleepiness for that hour, or null when there was none. */
  predicted: number | null;
}

const WHO = /^[A-Za-z0-9_-]{1,40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseRating(v: unknown): Rating | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const felt = r.felt;
  const predicted = r.predicted;
  if (typeof r.who !== "string" || !WHO.test(r.who)) return null;
  if (typeof r.t !== "string" || !ISO.test(r.t) || typeof r.hour !== "string" || !ISO.test(r.hour)) return null;
  if (typeof felt !== "number" || !Number.isInteger(felt) || felt < 1 || felt > 9) return null;
  if (predicted !== null && (typeof predicted !== "number" || !Number.isFinite(predicted) || predicted < 1 || predicted > 9)) return null;
  return { who: r.who, t: r.t, hour: r.hour, felt, predicted: predicted === null ? null : Math.round(predicted * 100) / 100 };
}

/** A stored list, cleaned: well-formed ratings only, the newest RATINGS_MAX kept. */
export function parseRatings(v: unknown): Rating[] {
  if (!Array.isArray(v)) return [];
  return v.map(parseRating).filter((r): r is Rating => r !== null).slice(-RATINGS_MAX);
}

export interface Comparison {
  ratings: number;
  /** Ratings that have a prediction to compare with. */
  pairs: number;
  need: number;
  ready: boolean;
  /** Mean of felt minus predicted. */
  mean_difference?: number;
  /** Mean of the absolute gap. */
  mean_gap?: number;
  /** How many were within `close` points. */
  close?: number;
  direction?: "sleepier" | "more alert" | "the same";
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** The same arithmetic as engine/signals.py compare_ratings. */
export function compareRatings(records: Pick<Rating, "felt" | "predicted">[], minPairs: number, close: number): Comparison {
  const pairs = records.filter((r) => r.predicted !== null && r.felt >= 1 && r.felt <= 9).map((r) => r.felt - (r.predicted as number));
  const out: Comparison = { ratings: records.length, pairs: pairs.length, need: minPairs, ready: pairs.length >= minPairs };
  if (!out.ready) return out;
  const mean = pairs.reduce((s, d) => s + d, 0) / pairs.length;
  return {
    ...out,
    mean_difference: round2(mean),
    mean_gap: round2(pairs.reduce((s, d) => s + Math.abs(d), 0) / pairs.length),
    close: pairs.filter((d) => Math.abs(d) <= close).length,
    direction: mean > 0 ? "sleepier" : mean < 0 ? "more alert" : "the same",
  };
}

/** Fills {name} places in one of the engine's sentences. */
export const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
