import Legend from "@/components/Legend";
import { twilight } from "@/lib/circadian";
import type { MapData } from "@/lib/types";

export type ColorMode = "state" | "clock";

export const hasBodyClock = (map: MapData) => map.nodes.some((n) => n.body_clock != null);

const BAR = `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => twilight(i * 2)).join(", ")})`;

/** The "Colour by" switch for the map, with the legend that goes with the choice. */
export default function ColorBy({ map, mode, onChange }: { map: MapData; mode: ColorMode; onChange: (m: ColorMode) => void }) {
  return (
    <div className="board-tools">
      {mode === "clock" ? (
        <div className="clock-legend" aria-label="Body clock colour scale">
          HR low
          <span className="clock-legend-bar" style={{ background: BAR }} />
          +24 h
        </div>
      ) : (
        <Legend map={map} />
      )}
      {hasBodyClock(map) && (
        <label className="board-day">
          Colour by
          <select value={mode} onChange={(e) => onChange(e.target.value as ColorMode)}>
            <option value="state">State</option>
            <option value="clock">Body clock</option>
          </select>
        </label>
      )}
    </div>
  );
}

/** One line under the heading that says what the body-clock colours mean. */
export function ClockNote() {
  return (
    <p className="map-note">
      <strong>Coloured by body clock.</strong> Each circle takes the colour of where its hours fall in the body&apos;s day, counted from each person&apos;s
      heart-rate low. Hours from the same part of the body&apos;s day sit together, which is why the map forms a ring. A dot still sits on the circle whose
      numbers fit its latest reading, so it does not have to move round the ring in order.
    </p>
  );
}
