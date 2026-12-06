import { FLOW_STATES, moves, type Flow } from "@/lib/flow";
import { stateDef } from "@/lib/states";
import type { MapData } from "@/lib/types";

const W = 640;
const H = 410;
// Fixed places, so every person's diagram reads the same way: sleep on the left, the
// waking states to the right, Fatigued between Rested and Asleep.
const AT: Record<string, [number, number]> = {
  asleep: [92, 165],
  rested: [312, 165],
  active: [528, 82],
  recovering: [528, 292],
  fatigued: [204, 335],
};
const INK = "#10162a";

const radius = (share: number) => 20 + 44 * Math.sqrt(share);
const unit = (x: number, y: number): [number, number] => {
  const d = Math.hypot(x, y) || 1;
  return [x / d, y / d];
};

/**
 * Five circles, one per state, sized by the share of recorded hours spent there, joined
 * by arrows whose thickness is how often the next hour was the other state.
 */
export default function StateFlowDiagram({ map, flow, label }: { map: MapData; flow: Flow; label: string }) {
  const all = moves(flow);
  const most = Math.max(1, ...all.map((m) => m.count));
  const share = (k: string) => (flow.total ? (flow.hours[k] ?? 0) / flow.total : 0);
  const r = (k: string) => radius(share(k));

  const arrows = all
    .filter((m) => AT[m.from] && AT[m.to])
    .map((m) => {
      const [ax, ay] = AT[m.from];
      const [bx, by] = AT[m.to];
      const [ux, uy] = unit(bx - ax, by - ay);
      const dist = Math.hypot(bx - ax, by - ay);
      // Bend to one side of the straight line, so the arrow back takes the other side.
      const cx = (ax + bx) / 2 - uy * dist * 0.2;
      const cy = (ay + by) / 2 + ux * dist * 0.2;
      const width = 1.5 + 9 * (m.count / most);
      const head = 7 + width * 0.9;
      const [sx, sy] = unit(cx - ax, cy - ay);
      const [ex, ey] = unit(cx - bx, cy - by);
      const start: [number, number] = [ax + sx * (r(m.from) + 3), ay + sy * (r(m.from) + 3)];
      const tip: [number, number] = [bx + ex * (r(m.to) + 4), by + ey * (r(m.to) + 4)];
      const end: [number, number] = [tip[0] + ex * head, tip[1] + ey * head];
      const half = head * 0.55;
      const headPoints = [tip, [end[0] - ey * half, end[1] + ex * half], [end[0] + ey * half, end[1] - ex * half]].map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
      const mid: [number, number] = [0.25 * start[0] + 0.5 * cx + 0.25 * end[0], 0.25 * start[1] + 0.5 * cy + 0.25 * end[1]];
      return { m, width, headPoints, mid, d: `M${start[0].toFixed(1)},${start[1].toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${end[0].toFixed(1)},${end[1].toFixed(1)}`, color: stateDef(map, m.from).color };
    });
  // Percentages only on the moves that matter, so the picture stays readable.
  const labelled = arrows.filter((a) => a.m.count >= 2 && a.m.share >= 0.1);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="flow-svg" role="img" aria-label={label}>
      <g>
        {[...arrows].reverse().map((a) => (
          <g key={`${a.m.from}-${a.m.to}`} opacity={0.8}>
            <path d={a.d} fill="none" stroke={a.color} strokeWidth={a.width} strokeLinecap="round" />
            <polygon points={a.headPoints} fill={a.color} />
          </g>
        ))}
      </g>
      <g>
        {FLOW_STATES.map((k) => {
          const [x, y] = AT[k];
          const def = stateDef(map, k);
          const rr = r(k);
          const seen = (flow.hours[k] ?? 0) > 0;
          // The name goes inside only when the circle is wide enough for the longest one ("Recovering").
          const big = rr >= 46;
          return (
            <g key={k} opacity={seen ? 1 : 0.35}>
              <circle cx={x} cy={y} r={rr} fill={def.color} stroke="#fff" strokeWidth={3} />
              {big ? (
                <>
                  <text x={x} y={y - 3} textAnchor="middle" className="flow-name" fill={INK}>
                    {def.label}
                  </text>
                  <text x={x} y={y + 15} textAnchor="middle" className="flow-share" fill={INK}>
                    {Math.round(share(k) * 100)}%
                  </text>
                </>
              ) : (
                <>
                  <text x={x} y={y + 4.5} textAnchor="middle" className="flow-share" fill={INK}>
                    {seen ? `${Math.max(1, Math.round(share(k) * 100))}%` : "0"}
                  </text>
                  {/* Active sits at the top with arrows leaving below it, so its name goes above. */}
                  <text x={x} y={k === "active" ? y - rr - 9 : y + rr + 17} textAnchor="middle" className="flow-name flow-name-out">
                    {def.label}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </g>
      <g>
        {labelled.map((a) => (
          <g key={`l-${a.m.from}-${a.m.to}`} transform={`translate(${a.mid[0].toFixed(1)}, ${a.mid[1].toFixed(1)})`}>
            <rect x={-17} y={-10} width={34} height={20} rx={10} className="flow-pill" />
            <text textAnchor="middle" dy="0.34em" className="flow-pct">
              {Math.round(a.m.share * 100)}%
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
