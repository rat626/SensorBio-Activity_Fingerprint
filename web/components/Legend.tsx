import type { MapData } from "@/lib/types";
import { ASLEEP } from "@/lib/states";

export default function Legend({ map, withAsleep = false }: { map: MapData; withAsleep?: boolean }) {
  const items = withAsleep ? [...map.states, ASLEEP] : map.states;
  return (
    <ul className="legend" aria-label="States">
      {items.map((s) => (
        <li key={s.key}>
          <span className="swatch" style={{ background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}
