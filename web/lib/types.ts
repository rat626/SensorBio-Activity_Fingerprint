// The shared data contract from the build plan. Thread 2 writes these files, the site reads them.

export type StateKey = "rested" | "active" | "recovering" | "fatigued" | "asleep" | (string & {});

export interface StateDef {
  key: StateKey;
  label: string;
  color: string;
}

export type FeatureVector = Record<string, number>;

export interface MapNode {
  id: string;
  state: StateKey;
  x: number; // 0..1
  y: number; // 0..1
  size: number;
  means?: FeatureVector;
  /** Centre in the scaled feature space, used to place a live reading. */
  center?: FeatureVector;
  /** Mean hours since the heart-rate low for the hours in this circle, 0 to 24. */
  body_clock?: number | null;
  /** Mean predicted sleepiness (Karolinska scale, 1 to 9) of the hours in this circle. */
  kss?: number | null;
}

export interface Scaling {
  features: string[];
  mean: FeatureVector;
  std: FeatureVector;
}

export interface MapData {
  generated_at: string;
  states: StateDef[];
  nodes: MapNode[];
  edges: [string, string][];
  scaling?: Scaling;
  /** "rules" when the states were assigned by rules on each circle's averages. */
  labelling?: string;
  /** Group heart rate (bpm) at or above which an hour counts as Active without steps. */
  hr_moderate?: number | null;
}

export interface Person {
  alias: string;
  label: string;
  days: string[];
  /** Usual state for each hour of the day (index = hour, Central time). */
  usual_states?: (StateKey | null)[];
  /** "own" when readings are compared with this person's own averages, "group" when with the team's. */
  scaled_by?: string;
  /** The circadian fit of this person's heart rate. Written by the state engine when it has one. */
  circadian?: Circadian | null;
  /** Resting heart rate (bpm, taken from sleep) and the heart rate at or above which an hour counts as Active. */
  hr_rest?: number | null;
  hr_moderate?: number | null;
}

/**
 * Fitted heart rate = baseline - amp * cos(2π(t - phi) / 24) + d * steps, with t in clock
 * hours. phi is the clock hour of the heart-rate low.
 */
export interface Circadian {
  phi: number;
  baseline: number;
  amp: number;
  d?: number | null;
  /** "own": fitted from this person's data. "group": the group's median, used when theirs is too thin. */
  source?: "own" | "group" | (string & {});
}

export interface TimelineRow {
  t: string;
  node: string | null;
  state: StateKey;
  hr?: number | null;
  rmssd?: number | null;
  steps?: number | null;
  temp?: number | null;
  workout?: boolean;
  sleep_only_state?: StateKey | null;
  /** Hours since this person's heart-rate low, 0 to 24. Waking hours only. */
  body_clock?: number | null;
  /** cos of the body clock: +1 at the heart-rate low, -1 twelve hours later. */
  clock_cos?: number | null;
  /** Predicted sleepiness as a share of the severe line: kss / 7. 1.0 or more is flagged. Null asleep and before a first recorded sleep. */
  fatigue_risk?: number | null;
  /** Three-process model of alertness, waking hours: alertness on the model's scale (higher is more alert). */
  alertness?: number | null;
  /** Predicted Karolinska Sleepiness Scale, 1 (very alert) to 9 (very sleepy). */
  kss?: number | null;
  /** The same with the model's peak moved to this person's fitted phase. The engine's own adaptation; comparison only. */
  kss_personal?: number | null;
  /** This reading's own hours awake, length of the last sleep, and their sum with missed sleep counted: awake + max(0, 8.16 - sleep). */
  hours_awake?: number | null;
  sleep_hours?: number | null;
  effective_awake?: number | null;
}

export type Timeline = Record<string, TimelineRow[]>;

export interface NowPerson {
  alias: string;
  node: string | null;
  state: StateKey;
  hours_fatigued_today: number;
  live?: boolean;
  /** Minutes between this person's newest reading and as_of (or now, for a live reading). */
  reading_age_minutes?: number;
  /** Display name, sent by the live route for a wearer who is not in people.json. */
  label?: string;
  /** A live reading only: "auto" when the row follows whichever band synced most recently, "pinned" for one named wearer. */
  follow?: "auto" | "pinned";
  /**
   * Set on the site for a live reading that meets the engine's "possibly asleep" rule
   * (lib/asleepCheck.ts): the label and note to show in place of the waking state.
   * measured_state keeps the state the numbers were placed in.
   */
  possibly_asleep?: { label: string; note: string; basis?: "own" | "group" };
  measured_state?: StateKey;
  /** Time of this person's newest reading. */
  t?: string;
  /** Sent by the live route: the numbers the reading was placed by. */
  hr?: number | null;
  rmssd?: number | null;
  steps?: number | null;
  hours_awake?: number | null;
  /** Length of the last sleep, and hours awake with missed sleep counted: awake + max(0, 8.16 - sleep). */
  sleep_hours?: number | null;
  effective_awake?: number | null;
  /** Predicted sleepiness (Karolinska scale) at this person's newest reading, in the snapshot. */
  kss?: number | null;
  /** Set on the site while a single live reading points to another state and the dot is held. */
  pending_state?: StateKey;
  /** Set on the site when the live dot last changed state: the state it left and when. */
  moved_from?: StateKey;
  moved_at?: number;
}

export interface NowData {
  as_of: string;
  people: NowPerson[];
}

export interface AllData {
  map: MapData;
  people: Person[];
  timeline: Timeline;
  now: NowData;
}

/** One dot on the map. */
export interface Placement {
  alias: string;
  label?: string;
  node: string | null;
  state: StateKey;
  live?: boolean;
  possibly_asleep?: { label: string; note: string; basis?: "own" | "group" };
}
