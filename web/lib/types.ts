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
}

export interface Person {
  alias: string;
  label: string;
  days: string[];
  /** Usual state for each hour of the day (index = hour, Central time). */
  usual_states?: (StateKey | null)[];
  /** "own" when readings are compared with this person's own averages, "group" when with the team's. */
  scaled_by?: string;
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
  /** Time of this person's newest reading. */
  t?: string;
  /** Sent by the live route: the numbers the reading was placed by. */
  hr?: number | null;
  rmssd?: number | null;
  steps?: number | null;
  hours_awake?: number | null;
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
}
