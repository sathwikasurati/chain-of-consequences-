"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export type GraphNode = {
  slug: string;
  label: string;
  name: string;
  sub: string;
  state?: { text: string; tone: "neutral" | "gold" | "blue" | "green" | "warn" };
  ring?: boolean;
};
export type GraphEdge = { id: string; from: string; to: string; kind: "dependency" | "event" | "execution"; label?: string };
export type GraphSignal = { id: string; from: string; to: string; kind: "event" | "execution" };

const W = 760;
const H = 430;
const NODE_W = 214;
const NODE_H = 92;
const POS: Record<string, { x: number; y: number }> = {
  "library-a": { x: 380, y: 86 },
  "project-b": { x: 165, y: 326 },
  "project-c": { x: 595, y: 326 },
};
const TONES = {
  neutral: "#646b67", gold: "#6b5530", blue: "#1f4e79", green: "#1e5631", warn: "#8a4b12",
};

function pos(slug: string, i: number) {
  return POS[slug] ?? { x: 120 + (i % 4) * 170, y: 220 };
}

/** Curved path between two node centres, offset so parallel edges do not overlap. */
function edgePath(a: { x: number; y: number }, b: { x: number; y: number }, bend: number) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = mx + (-dy / len) * bend;
  const cy = my + (dx / len) * bend;
  return `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`;
}

const BEND: Record<GraphEdge["kind"], number> = { dependency: 0, event: 34, execution: -28 };

export function EcosystemGraph({
  nodes, edges, signals = [], selected, onSelect, title = "Project dependency graph", compact = false, onSignalDone,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  signals?: GraphSignal[];
  selected?: string | null;
  onSelect?: (slug: string) => void;
  title?: string;
  compact?: boolean;
  onSignalDone?: (s: GraphSignal) => void;
}) {
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const positions = useMemo(() => Object.fromEntries(nodes.map((n, i) => [n.slug, pos(n.slug, i)])), [nodes]);
  const highlighted = useMemo(() => {
    if (!selected) return null;
    return new Set(edges.filter((e) => e.from === selected || e.to === selected).map((e) => e.id));
  }, [selected, edges]);

  const vbW = W / scale;
  const vbH = H / scale;
  const viewBox = `${(W - vbW) / 2 - pan.x} ${(H - vbH) / 2 - pan.y} ${vbW} ${vbH}`;
  const zoom = (f: number) => setScale((s) => Math.min(2.2, Math.max(0.6, +(s * f).toFixed(2))));
  const reset = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest(".g-node")) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag.current || !svgRef.current) return;
    const k = vbW / svgRef.current.clientWidth;
    setPan({ x: drag.current.px + (e.clientX - drag.current.x) * k, y: drag.current.py + (e.clientY - drag.current.y) * k });
  };
  const onPointerUp = () => (drag.current = null);

  const onKey = (e: KeyboardEvent<SVGGElement>, slug: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect?.(slug);
    }
  };
  const onShellKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "+" || e.key === "=") zoom(1.2);
    else if (e.key === "-") zoom(1 / 1.2);
    else if (e.key === "0") reset();
  };

  return (
    <div className="graph-shell" onKeyDown={onShellKey}>
      {!compact ? (
        <div className="graph-toolbar" role="toolbar" aria-label="Graph view controls">
          <button className="btn btn-secondary btn-sm" onClick={() => zoom(1.2)} aria-label="Zoom in">+</button>
          <button className="btn btn-secondary btn-sm" onClick={() => zoom(1 / 1.2)} aria-label="Zoom out">−</button>
          <button className="btn btn-secondary btn-sm" onClick={reset}>Reset view</button>
        </div>
      ) : null}
      <svg
        ref={svgRef} className="graph-svg" viewBox={viewBox} role="group" aria-label={title}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        style={{ cursor: drag.current ? "grabbing" : "grab" }}
      >
        <defs>
          <marker id="arrow-dep" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#8f9892" />
          </marker>
          <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#f0eee8" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x={-W} y={-H} width={W * 3} height={H * 3} fill="url(#grid)" />
        {edges.map((e, i) => {
          const a = positions[e.from];
          const b = positions[e.to];
          if (!a || !b) return null;
          const d = edgePath(a, b, BEND[e.kind]);
          const cls = e.kind === "dependency" ? "g-edge-dep" : e.kind === "event" ? "g-edge-event" : "g-edge-exec";
          const state = highlighted ? (highlighted.has(e.id) ? " g-edge-hl" : " g-edge-dim") : "";
          return (
            <g key={e.id}>
              <path
                id={`edge-${e.id}`} d={d} className={cls + state}
                markerEnd={e.kind === "dependency" ? "url(#arrow-dep)" : undefined}
                style={mounted ? { animation: `page-in 0.5s ${0.1 + i * 0.08}s both` } : undefined}
              />
              <title>{e.label ?? e.kind}</title>
            </g>
          );
        })}
        {signals.map((s) => (
          <Pulse key={s.id} signal={s} positions={positions} onDone={onSignalDone} />
        ))}
        {nodes.map((n, i) => {
          const p = positions[n.slug];
          const isSel = selected === n.slug;
          return (
            <g
              key={n.slug} className="g-node" role="button" tabIndex={onSelect ? 0 : -1} aria-pressed={isSel}
              aria-label={`${n.label}: ${n.name}. ${n.state?.text ?? ""}`}
              onClick={() => onSelect?.(n.slug)} onKeyDown={(e) => onKey(e, n.slug)}
              transform={`translate(${p.x - NODE_W / 2} ${p.y - NODE_H / 2})`}
              style={mounted ? { animation: `page-in 0.45s ${i * 0.1}s both` } : undefined}
            >
              {n.ring ? <rect className="g-ring" x={-4} y={-4} width={NODE_W + 8} height={NODE_H + 8} rx={9} /> : null}
              <rect className="g-card" width={NODE_W} height={NODE_H} rx={6} />
              <rect width={4} height={NODE_H} rx={2} fill={n.slug === "library-a" ? "#a38a59" : n.slug === "project-b" ? "#7fa48a" : "#7f9db8"} />
              <text className="g-label" x={16} y={22}>{n.label}</text>
              <text className="g-name" x={16} y={44}>{n.name}</text>
              <text className="g-sub" x={16} y={62}>{n.sub}</text>
              {n.state ? (
                <text className="g-state" x={16} y={80} fill={TONES[n.state.tone]}>{n.state.text}</text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="graph-legend" aria-label="Legend">
        <span><i className="legend-line" aria-hidden="true" /> Depends on (arrow points to the dependency)</span>
        <span><i className="legend-line event" aria-hidden="true" /> Watches for upstream events</span>
        <span><i className="legend-line exec" aria-hidden="true" /> Activated by another commitment&apos;s execution</span>
      </div>
    </div>
  );
}

/** A dot travelling along an edge. Uses native SVG geometry and requestAnimationFrame. */
function Pulse({ signal, positions, onDone }: { signal: GraphSignal; positions: Record<string, { x: number; y: number }>; onDone?: (s: GraphSignal) => void }) {
  const pathRef = useRef<SVGPathElement>(null);
  const [pt, setPt] = useState<{ x: number; y: number } | null>(null);
  const done = useCallback(() => onDone?.(signal), [onDone, signal]);
  const a = positions[signal.from];
  const b = positions[signal.to];
  const d = a && b ? edgePath(a, b, signal.kind === "event" ? BEND.event : BEND.execution) : null;

  useEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const total = path.getTotalLength();
    if (reduce) {
      const end = path.getPointAtLength(total);
      setPt({ x: end.x, y: end.y });
      const t = setTimeout(done, 600);
      return () => clearTimeout(t);
    }
    let raf = 0;
    const start = performance.now();
    const dur = 1300;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const p = path.getPointAtLength(total * eased);
      setPt({ x: p.x, y: p.y });
      if (t < 1) raf = requestAnimationFrame(tick);
      else setTimeout(done, 350);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [d, done]);

  if (!d) return null;
  return (
    <g aria-hidden="true">
      <path ref={pathRef} d={d} fill="none" stroke="none" />
      <path d={d} fill="none" className={signal.kind === "event" ? "g-edge-event g-edge-hl" : "g-edge-exec g-edge-hl"} />
      {pt ? (
        <>
          <circle cx={pt.x} cy={pt.y} r={13} className={signal.kind === "event" ? "g-pulse" : "g-pulse-exec"} opacity={0.18} />
          <circle cx={pt.x} cy={pt.y} r={6.5} className={signal.kind === "event" ? "g-pulse" : "g-pulse-exec"} />
        </>
      ) : null}
    </g>
  );
}
