"use client";
import { useState } from "react";
import { EcosystemGraph, type GraphEdge, type GraphNode, type GraphSignal } from "./EcosystemGraph";

const BASE_NODES: GraphNode[] = [
  { slug: "library-a", label: "Library A", name: "Keystone Auth", sub: "Shared authentication library" },
  { slug: "project-b", label: "Project B", name: "Harbour Market", sub: "E-commerce application" },
  { slug: "project-c", label: "Project C", name: "Campus Portal", sub: "University portal" },
];
const EDGES: GraphEdge[] = [
  { id: "d1", from: "project-b", to: "library-a", kind: "dependency", label: "Project B depends on Library A" },
  { id: "d2", from: "project-c", to: "library-a", kind: "dependency", label: "Project C depends on Library A" },
  { id: "e1", from: "library-a", to: "project-b", kind: "event", label: "Project B watches Library A for critical releases" },
  { id: "x1", from: "project-b", to: "project-c", kind: "execution", label: "Project C's commitment waits for Project B's" },
];
const STATES = [
  { a: "Ready", b: "100 tCOC locked, waiting", c: "60 tCOC locked, waiting" },
  { a: "Critical release published", b: "Active: migration needed", c: "Waiting for Project B" },
  { a: "Critical release published", b: "Executed: contributor paid", c: "Active: its own bounty is open" },
];

/** Landing-page illustration only. It does not read or change any real state. */
export function HeroIllustration() {
  const [phase, setPhase] = useState(0);
  const [signals, setSignals] = useState<GraphSignal[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const st = STATES[phase];
  const nodes = BASE_NODES.map((n) => ({
    ...n,
    state: { text: n.slug === "library-a" ? st.a : n.slug === "project-b" ? st.b : st.c, tone: (n.slug === "project-b" && phase >= 1) || (n.slug === "project-c" && phase === 2) ? ("blue" as const) : ("neutral" as const) },
    ring: (n.slug === "project-b" && phase === 1) || (n.slug === "project-c" && phase === 2),
  }));
  function next() {
    if (phase === 0) { setSignals([{ id: `a${Date.now()}`, from: "library-a", to: "project-b", kind: "event" }]); setPhase(1); }
    else if (phase === 1) { setSignals([{ id: `b${Date.now()}`, from: "project-b", to: "project-c", kind: "execution" }]); setPhase(2); }
    else { setSignals([]); setPhase(0); }
  }
  return (
    <figure className="figure" style={{ margin: 0 }}>
      <EcosystemGraph nodes={nodes} edges={EDGES} signals={signals} onSignalDone={(s) => setSignals((l) => l.filter((x) => x.id !== s.id))} selected={selected} onSelect={(s) => setSelected((c) => (c === s ? null : s))} compact title="Illustration: Library A connected to Project B and Project C" />
      <div className="row" style={{ marginTop: "0.75rem", justifyContent: "space-between" }}>
        <figcaption style={{ margin: 0 }}>Illustration only. Select a project to highlight its connections.</figcaption>
        <button className="btn btn-secondary btn-sm" onClick={next}>
          {phase === 0 ? "Publish a critical release" : phase === 1 ? "Approve and execute" : "Start again"}
        </button>
      </div>
    </figure>
  );
}
