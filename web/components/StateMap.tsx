"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { layoutMap, MAP_H as H, MAP_W as W } from "@/lib/layout";
import { twilight } from "@/lib/circadian";
import type { MapData, MapNode, Placement } from "@/lib/types";
import { dotText, stateDef } from "@/lib/states";

const SHELF = 76;

interface Props {
  map: MapData;
  placements: Placement[];
  /** Aliases in a fixed order, so each sleeping person keeps the same seat on the shelf. */
  order: string[];
  onSelect?: (alias: string) => void;
  focus?: string | null;
  /** Node ids the focused person has visited so far, oldest first. */
  trail?: string[];
  animate?: boolean;
  /**
   * Hours one person has spent on each circle. When given, the map becomes that person's
   * fingerprint: circles they never visited fade out and the rest are sized by their hours.
   */
  visits?: Record<string, number>;
  /** Hide the Asleep shelf under the map. */
  noShelf?: boolean;
  /** "clock" colours each circle by its body-clock hour and labels the ring from the heart-rate low. */
  colorBy?: "state" | "clock";
}

export default function StateMap({ map, placements, order, onSelect, focus, trail, animate = true, visits, noShelf = false, colorBy = "state" }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  // Mapper-style view: drag the background to pan, scroll or +/- to zoom, click a circle to pick it.
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [pick, setPick] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ px: number; py: number; vx: number; vy: number; moved: boolean } | null>(null);
  const toSvg = (clientX: number, clientY: number) => {
    const el = svgRef.current;
    if (!el) return { x: 0, y: 0, s: 1 };
    const r = el.getBoundingClientRect();
    const s = W / r.width;
    return { x: (clientX - r.left) * s, y: (clientY - r.top) * s, s };
  };
  const zoomAt = (factor: number, cx = W / 2, cy = H / 2) =>
    setView((v) => {
      const k = Math.min(4, Math.max(0.6, v.k * factor));
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const pt = toSvg(e.clientX, e.clientY);
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, pt.x, pt.y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    drag.current = { px: e.clientX, py: e.clientY, vx: view.x, vy: view.y, moved: false };
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const { s } = toSvg(0, 0);
    const dx = (e.clientX - d.px) * s;
    const dy = (e.clientY - d.py) * s;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setPanning(true);
      (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    }
    setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
  };
  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    setPanning(false);
    if (d && !d.moved && (e.target as Element).tagName === "svg") {
      setPick(null);
      setHover(null);
    }
  };
  // The drawing is scaled down on a phone, so the dots are drawn larger there to stay readable.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const DOT_R = narrow ? 21 : 13;
  const nodesById = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const spots = useMemo(() => layoutMap(map), [map]);
  const nodeXY = (n: MapNode): [number, number] => {
    const s = spots.get(n.id)!;
    return [s.x, s.y];
  };
  const nodeR = (n: MapNode) => {
    const r = spots.get(n.id)!.r;
    if (!visits) return r;
    const h = visits[n.id] ?? 0;
    return h > 0 ? r * (0.55 + 0.75 * Math.sqrt(h / maxVisit)) : r * 0.6;
  };
  const showShelf = !noShelf;
  const maxVisit = visits ? Math.max(1, ...Object.values(visits)) : 1;
  const totalH = H + (showShelf ? SHELF : 0);

  // Work out where each dot sits: spread around the circle when several people share it.
  const dots = useMemo(() => {
    const byNode = new Map<string, Placement[]>();
    for (const p of placements) {
      if (p.node && nodesById.has(p.node)) {
        const list = byNode.get(p.node) ?? [];
        list.push(p);
        byNode.set(p.node, list);
      }
    }
    const out: { p: Placement; x: number; y: number }[] = [];
    for (const [id, list] of byNode) {
      const [cx, cy] = nodeXY(nodesById.get(id)!);
      const sorted = [...list].sort((a, b) => order.indexOf(a.alias) - order.indexOf(b.alias));
      const ring = sorted.length === 1 ? 0 : sorted.length === 2 ? DOT_R + 5 : DOT_R + 10;
      sorted.forEach((p, i) => {
        const a = (2 * Math.PI * i) / sorted.length - Math.PI / 2 + (sorted.length === 2 ? Math.PI / 2 : 0);
        out.push({ p, x: cx + ring * Math.cos(a), y: cy + ring * Math.sin(a) });
      });
    }
    for (const p of placements) {
      if (p.node && nodesById.has(p.node)) continue;
      const seat = Math.max(order.indexOf(p.alias), 0);
      out.push({ p, x: (narrow ? 190 : 150) + seat * (DOT_R * 2 + 14), y: H + SHELF / 2 });
    }
    return out.sort((a, b) => a.p.alias.localeCompare(b.p.alias));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, nodesById, order, spots, DOT_R, narrow]);

  const dense = map.nodes.length > 20;

  // State names. On a small map: one per state, above its highest circle. On a dense map the
  // states interleave, so a name goes beside each sizeable group of joined circles of one state,
  // pushed away from the middle of the map so it does not sit on top of circles.
  const labels = useMemo(() => {
    const out: { key: string; text: string; x: number; y: number; anchor?: "start" | "middle" | "end" }[] = [];
    if (!dense) {
      for (const s of map.states) {
        const ns = map.nodes.filter((n) => n.state === s.key);
        if (ns.length === 0) continue;
        const top = ns.reduce((a, b) => (nodeXY(a)[1] - nodeR(a) < nodeXY(b)[1] - nodeR(b) ? a : b));
        const [x, y] = nodeXY(top);
        out.push({ key: s.key, text: s.label, x, y: y - nodeR(top) - 10 });
      }
      return out;
    }
    const cx = map.nodes.reduce((sum, n) => sum + nodeXY(n)[0], 0) / map.nodes.length;
    const cy = map.nodes.reduce((sum, n) => sum + nodeXY(n)[1], 0) / map.nodes.length;
    // For each state, find the quarter of the ring that holds most of its circles and put the
    // name just outside the ring there.
    const polar = map.nodes.map((n) => {
      const [x, y] = nodeXY(n);
      return { n, ang: Math.atan2(y - cy, x - cx), rad: Math.hypot(x - cx, y - cy) + nodeR(n) };
    });
    const span = Math.PI / 2;
    const between = (a: number, from: number) => ((a - from + 4 * Math.PI) % (2 * Math.PI)) <= span;
    for (const s of map.states) {
      const mine = polar.filter((p) => p.n.state === s.key);
      if (mine.length === 0) continue;
      let best = mine.slice(0, 1);
      for (const start of mine) {
        const inside = mine.filter((p) => between(p.ang, start.ang));
        if (inside.length > best.length) best = inside;
      }
      const mx = best.reduce((sum, p) => sum + Math.cos(p.ang), 0);
      const my = best.reduce((sum, p) => sum + Math.sin(p.ang), 0);
      const ang = Math.atan2(my, mx);
      // Clear every circle near that direction, whatever its state.
      const near = polar.filter((p) => Math.abs(((p.ang - ang + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) < 0.3);
      const rad = Math.max(...best.map((p) => p.rad), ...near.map((p) => p.rad)) + 24;
      const anchor = Math.cos(ang) > 0.35 ? "start" : Math.cos(ang) < -0.35 ? "end" : "middle";
      let x = cx + rad * Math.cos(ang);
      let y = cy + rad * Math.sin(ang) * 0.92;
      x = anchor === "end" ? Math.max(92, x) : anchor === "start" ? Math.min(W - 110, x) : Math.min(W - 70, Math.max(70, x));
      y = Math.min(H - 10, Math.max(20, y));
      for (const o of out) if (Math.abs(o.y - y) < 24 && Math.abs(o.x - x) < 130) y = o.y + (y >= o.y ? 26 : -26);
      out.push({ key: s.key, text: s.label, x, y, anchor });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, spots, dense]);

  // Body-clock labels just outside the ring. The engine starts the layout with the heart-rate
  // low at the top and later hours clockwise, then lets the circles settle, so these are rough.
  const clockLabels = useMemo(() => {
    if (colorBy !== "clock" || map.nodes.length === 0) return [];
    const xs = map.nodes.map((n) => nodeXY(n)[0]);
    const ys = map.nodes.map((n) => nodeXY(n)[1]);
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
    return [
      { text: "HR low", x: midX, y: Math.max(14, Math.min(...ys) - 30), anchor: "middle" as const },
      { text: "+6 h", x: Math.min(W - 6, Math.max(...xs) + 34), y: midY, anchor: "end" as const },
      { text: "+12 h", x: midX, y: Math.min(H - 4, Math.max(...ys) + 40), anchor: "middle" as const },
      { text: "+18 h", x: Math.max(6, Math.min(...xs) - 34), y: midY, anchor: "start" as const },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, spots, colorBy]);

  const trailPoints = (trail ?? [])
    .map((id) => nodesById.get(id))
    .filter((n): n is MapNode => !!n)
    .map((n) => nodeXY(n).join(","))
    .join(" ");

  const shown = hover ?? pick;
  const hovered = shown ? nodesById.get(shown) : null;
  const hoveredPeople = hovered ? placements.filter((p) => p.node === hovered.id).map((p) => p.alias) : [];

  return (
    <div className={`map-wrap is-mapper${pick ? " has-pick" : ""}${panning ? " is-panning" : ""}`}>
      <div className="map-tools">
        <button type="button" aria-label="Zoom in" onClick={() => zoomAt(1.25)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.25)}>−</button>
        <button type="button" onClick={() => { setView({ k: 1, x: 0, y: 0 }); setPick(null); }}>Recenter</button>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${totalH}`}
        className="map-svg"
        role="img"
        aria-label="State map with one dot per participant"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => { drag.current = null; setPanning(false); }}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        <g>
          {map.edges.map(([a, b]) => {
            const na = nodesById.get(a);
            const nb = nodesById.get(b);
            if (!na || !nb) return null;
            const [x1, y1] = nodeXY(na);
            const [x2, y2] = nodeXY(nb);
            return <line key={`${a}-${b}`} x1={x1} y1={y1} x2={x2} y2={y2} className={`map-edge${dense ? " is-dense" : ""}${visits ? " is-faded" : ""}`} />;
          })}
        </g>
        {trailPoints && !visits && <polyline points={trailPoints} className="map-trail" />}
        <g>
          {map.nodes.map((n) => {
            const [x, y] = nodeXY(n);
            const s = stateDef(map, n.state);
            return (
              <circle
                key={n.id}
                cx={x}
                cy={y}
                r={nodeR(n)}
                fill={colorBy === "clock" && n.body_clock != null ? twilight(n.body_clock) : s.color}
                stroke={colorBy === "clock" ? "#8f95a3" : undefined}
                strokeWidth={colorBy === "clock" ? 1 : undefined}
                className={`map-node${hover === n.id ? " is-hover" : ""}${pick === n.id ? " is-picked" : ""}${visits && !visits[n.id] ? " is-faded" : ""}`}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover((h) => (h === n.id ? null : h))}
                onClick={() => { setPick((p) => (p === n.id ? null : n.id)); setHover(null); }}
              />
            );
          })}
        </g>
        {pick && nodesById.get(pick) && (
          <circle cx={nodeXY(nodesById.get(pick)!)[0]} cy={nodeXY(nodesById.get(pick)!)[1]} r={nodeR(nodesById.get(pick)!) + 6} className="map-pick-halo" />
        )}
        <g>
          {/* On a dense map the states interleave, so names beside the ring mislead. The legend and hover carry them. */}
          {clockLabels.map((l) => (
            <text key={l.text} x={l.x} y={l.y} className="map-clock-label" textAnchor={l.anchor} dy="0.35em">
              {l.text}
            </text>
          ))}
          {(dense || colorBy === "clock" ? [] : labels).map((l) => (
            <text key={l.key} x={l.x} y={l.y} className="map-label" textAnchor={l.anchor ?? "middle"} dy={dense ? "0.35em" : undefined}>
              {l.text}
            </text>
          ))}
        </g>
        {trailPoints && visits && <polyline points={trailPoints} className="map-trail is-path" />}
        {showShelf && (
          <g>
            <line x1={24} x2={W - 24} y1={H + 4} y2={H + 4} className="map-shelf-line" />
            <text x={30} y={H + SHELF / 2 + 5} className="map-shelf-label">
              Asleep
            </text>
          </g>
        )}
        <g>
          {dots.map(({ p, x, y }) => (
            <g
              key={p.alias}
              className={`map-dot${p.live ? " is-live" : ""}${focus === p.alias ? " is-focus" : ""}${onSelect ? " is-link" : ""}`}
              style={{ transform: `translate(${x}px, ${y}px)`, transition: animate ? undefined : "none" }}
              role={onSelect ? "link" : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-label={`${p.label ?? `Participant ${p.alias}`}, ${p.possibly_asleep?.label ?? stateDef(map, p.state).label}${p.live ? ", live" : ""}`}
              onClick={onSelect ? () => onSelect(p.alias) : undefined}
              onKeyDown={onSelect ? (e) => (e.key === "Enter" || e.key === " ") && onSelect(p.alias) : undefined}
            >
              {p.live && <circle r={DOT_R + 6} className="map-dot-pulse" />}
              <circle r={DOT_R + 4.5} className="map-dot-halo" fill={stateDef(map, p.state).color} />
              <circle r={DOT_R} className="map-dot-body" />
              <text className="map-dot-letter" textAnchor="middle" dy="0.36em">
                {dotText(p.alias)}
              </text>
              {p.live && (
                <g transform={`translate(0, ${-DOT_R - 16})`}>
                  <rect x={-19} y={-9} width={38} height={17} rx={8.5} className="map-live-pill" />
                  <text textAnchor="middle" dy="0.3em" className="map-live-text">
                    LIVE
                  </text>
                </g>
              )}
            </g>
          ))}
        </g>
        </g>
      </svg>
      <div className="map-hint">Drag to pan · scroll to zoom · click a circle</div>
      {hovered && (
        <div
          className="map-tip"
          style={{
            left: `${((nodeXY(hovered)[0] * view.k + view.x) / W) * 100}%`,
            top: `${(((nodeXY(hovered)[1] + nodeR(hovered)) * view.k + view.y) / totalH) * 100}%`,
          }}
        >
          <div className="tip-title">
            <span className="swatch" style={{ background: stateDef(map, hovered.state).color }} />
            {stateDef(map, hovered.state).label}
          </div>
          {hovered.means && (
            <dl className="tip-grid">
              {hovered.means.hr != null && (<><dt>Heart rate</dt><dd>{Math.round(hovered.means.hr)} bpm</dd></>)}
              {hovered.means.rmssd != null && (<><dt>HRV</dt><dd>{Math.round(hovered.means.rmssd)} ms</dd></>)}
              {hovered.means.steps != null && (<><dt>Steps per hour</dt><dd>{Math.round(hovered.means.steps).toLocaleString("en-US")}</dd></>)}
              {hovered.means.hours_awake != null && (<><dt>Hours awake</dt><dd>{Math.round(hovered.means.hours_awake)}</dd></>)}
              {hovered.body_clock != null && (<><dt>Hours since HR low</dt><dd>{Math.round(hovered.body_clock)}</dd></>)}
            </dl>
          )}
          <div className="tip-foot">
            {visits
              ? visits[hovered.id]
                ? `${visits[hovered.id]} ${visits[hovered.id] === 1 ? "hour" : "hours"} spent here`
                : "Never been here"
              : hoveredPeople.length
                ? `Here now: ${hoveredPeople.join(", ")}`
                : "Nobody here right now"}
          </div>
        </div>
      )}
    </div>
  );
}
