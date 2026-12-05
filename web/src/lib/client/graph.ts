"use client";
import { useEffect, useRef, useState } from "react";
import type { GraphEdge, GraphNode, GraphSignal } from "@/components/EcosystemGraph";
import { STATUS_LABELS, type DisplayStatus } from "@/lib/shared/domain";
import { formatTokens } from "@/lib/shared/format";
import { useApi } from "./useApi";

export type ProjectView = {
  id: string; slug: string; label: string; name: string; description: string; kind: "LIBRARY" | "APPLICATION"; repo: string | null;
  onchainKey: string;
  dependencies: { slug: string; label: string; versionRange: string }[];
  dependents: { slug: string; label: string }[];
  maintainers: { role: string; name: string | null; address: string | null }[];
  commitments: { id: string; onchainId: number | null; title: string; triggerType: string; amount: string; parentId: string | null; source: string | null; displayStatus: DisplayStatus }[];
  events: { id: string; type: string; version: string; title: string; source: string; status: string; txHash: string | null; createdAt: string; matched: number[] }[];
};

const OPEN: DisplayStatus[] = ["CREATED", "FUNDED", "ACTIVE", "APPROVED"];
const TONE: Record<DisplayStatus, NonNullable<GraphNode["state"]>["tone"]> = {
  PENDING: "neutral", CREATED: "neutral", FUNDED: "gold", ACTIVE: "blue", APPROVED: "green", EXECUTED: "green", EXPIRED: "warn", REFUNDED: "neutral",
};

export function buildGraph(projects: ProjectView[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const byId = new Map(projects.flatMap((p) => p.commitments.map((c) => [c.id, p.slug] as const)));
  const nodes: GraphNode[] = projects.map((p) => {
    const latest = [...p.commitments].sort((a, b) => (b.onchainId ?? 0) - (a.onchainId ?? 0))[0];
    let state: GraphNode["state"];
    if (p.kind === "LIBRARY") {
      const ev = p.events[0];
      state = ev ? { text: `Latest event: v${ev.version} (${ev.status.toLowerCase()})`, tone: ev.status === "CONFIRMED" ? "gold" : "neutral" } : { text: "No events published", tone: "neutral" };
    } else if (latest) {
      state = { text: `#${latest.onchainId} ${STATUS_LABELS[latest.displayStatus]} · ${formatTokens(latest.amount)}`, tone: TONE[latest.displayStatus] };
    } else {
      state = { text: "No commitments yet", tone: "neutral" };
    }
    return {
      slug: p.slug, label: p.label, name: p.name,
      sub: p.kind === "LIBRARY" ? "Shared authentication library" : p.slug === "project-b" ? "E-commerce application" : "University portal",
      state,
      ring: !!latest && latest.displayStatus === "ACTIVE",
    };
  });
  const edges: GraphEdge[] = [];
  for (const p of projects) {
    for (const d of p.dependencies) {
      edges.push({ id: `dep-${p.slug}-${d.slug}`, from: p.slug, to: d.slug, kind: "dependency", label: `${p.label} depends on ${d.label} (${d.versionRange})` });
    }
    const watched = new Set(p.commitments.filter((c) => c.source && OPEN.includes(c.displayStatus)).map((c) => c.source!));
    for (const s of watched) {
      edges.push({ id: `evt-${s}-${p.slug}`, from: s, to: p.slug, kind: "event", label: `${p.label} has an open commitment watching ${s}` });
    }
    const parents = new Set(p.commitments.filter((c) => c.parentId).map((c) => byId.get(c.parentId!)).filter(Boolean) as string[]);
    for (const s of parents) {
      edges.push({ id: `exe-${s}-${p.slug}`, from: s, to: p.slug, kind: "execution", label: `${p.label} has a commitment activated by ${s}'s execution` });
    }
  }
  return { nodes, edges };
}

type ActivityItem = { id: string; kind: string; txHash: string | null; onchainId: number | null; layer: string };

/**
 * Turns newly indexed ON-CHAIN events into graph pulses. Items present at first load
 * are treated as history (no animation). Pulses only ever follow confirmed events.
 */
export function useChainSignals(projects: ProjectView[] | null) {
  const { data } = useApi<{ items: ActivityItem[] }>("/api/activity?layer=onchain&limit=40", { refreshMs: 4000 });
  const seen = useRef<Set<string> | null>(null);
  const [signals, setSignals] = useState<GraphSignal[]>([]);

  useEffect(() => {
    if (!data || !projects) return;
    if (!seen.current) {
      seen.current = new Set(data.items.map((i) => i.id));
      return;
    }
    const projectOf = (onchainId: number | null) =>
      projects.find((p) => p.commitments.some((c) => c.onchainId === onchainId))?.slug ?? null;
    const fresh = data.items.filter((i) => !seen.current!.has(i.id)).reverse();
    const next: GraphSignal[] = [];
    for (const i of fresh) {
      seen.current.add(i.id);
      if (i.kind === "CommitmentActivated") {
        const target = projectOf(i.onchainId);
        const triggeredByEvent = data.items.some((x) => x.kind === "EventRecorded" && x.txHash === i.txHash);
        if (target && triggeredByEvent) next.push({ id: `sig-${i.id}`, from: "library-a", to: target, kind: "event" });
      }
      if (i.kind === "DependentCommitmentActivated") {
        const target = projectOf(i.onchainId);
        const parentProject = data.items.find((x) => x.kind === "CommitmentExecuted" && x.txHash === i.txHash);
        const from = parentProject ? projectOf(parentProject.onchainId) : null;
        if (target && from) next.push({ id: `sig-${i.id}`, from, to: target, kind: "execution" });
      }
    }
    if (next.length) setSignals((s) => [...s, ...next]);
  }, [data, projects]);

  const done = (s: GraphSignal) => setSignals((list) => list.filter((x) => x.id !== s.id));
  return { signals, done };
}
