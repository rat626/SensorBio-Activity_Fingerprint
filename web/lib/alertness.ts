// The waking half of the three-process model of alertness (Åkerstedt, Folkard & Portin
// 2004), with the default settings listed in Ingre et al. 2014 (PLoS ONE 9:e108679). It
// mirrors engine/alertness.py and engine/config.py; the engine runs the full model along
// each person's real sleep and wake hours and writes the result to timeline.json. The site
// only carries a waking hour's value forward, for "what is likely next". Sources and what
// could not be confirmed are in engine/SOURCES.md.
//
// Alertness = S + C + U on the model's own scale.
//   S  sleep pressure: falls while awake.
//   C  24 h body-clock rhythm, highest at 16.8 h.
//   U  12 h rhythm that gives the afternoon dip.
// Predicted Karolinska Sleepiness Scale (KSS, 1 very alert to 9 very sleepy) = 10.6 - 0.6 x alertness.

const LOWER_ASYMPTOTE = 2.4;
const WAKE_RATE = 0.0353;
const C_AMPLITUDE = 2.5;
const ACROPHASE = 16.8;
const U_AMPLITUDE = 0.5;
const U_MESOR = -0.5;
const U_LAG = 3;
const KSS_CONSTANT = 10.6;
const KSS_SLOPE = -0.6;

/** "Severe sleepiness (KSS ≥ 7)", Ingre et al. 2014. */
export const KSS_SEVERE = 7;

/** S after `hours` awake. */
export const sAwake = (s: number, hours: number) => LOWER_ASYMPTOTE + (s - LOWER_ASYMPTOTE) * Math.exp(-WAKE_RATE * hours);
export const processC = (clock: number) => C_AMPLITUDE * Math.cos((2 * Math.PI * (clock - ACROPHASE)) / 24);
export const processU = (clock: number) => U_MESOR + U_AMPLITUDE * Math.cos((2 * Math.PI * (clock - ACROPHASE - U_LAG)) / 12);
/** Predicted KSS for an alertness score, kept within 1 to 9. */
export const kssFor = (alertness: number) => Math.min(9, Math.max(1, KSS_CONSTANT + KSS_SLOPE * alertness));

/**
 * Predicted KSS `lag` hours after a waking hour, if the person stays awake. `alertness` is
 * the engine's value for the hour starting at clock hour `hour` (taken at its middle).
 */
export function kssAhead(alertness: number, hour: number, lag: number): number {
  const mid = hour + 0.5;
  const s = alertness - processC(mid) - processU(mid);
  return kssFor(sAwake(s, lag) + processC(mid + lag) + processU(mid + lag));
}
