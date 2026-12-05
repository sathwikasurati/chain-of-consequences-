"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EcosystemGraph } from "@/components/EcosystemGraph";
import { ShowcaseNotice } from "@/components/ShowcaseNotice";
import { StatusBadge, ErrorNote, Skeleton, TxHash, Address } from "@/components/ui";
import { buildGraph, useChainSignals, type ProjectView } from "@/lib/client/graph";
import { useApi } from "@/lib/client/useApi";
import { TRIGGER_LABELS, type TriggerType } from "@/lib/shared/domain";
import { formatDateTime, formatTokens } from "@/lib/shared/format";

export function EcosystemView() {
  const { data, error, loading, reload } = useApi<{ projects: ProjectView[] }>("/api/projects", { refreshMs: 5000 });
  const [selected, setSelected] = useState<string | null>("library-a");
  const projects = data?.projects ?? null;
  const graph = useMemo(() => (projects ? buildGraph(projects) : null), [projects]);
  const { signals, done } = useChainSignals(projects);
  const current = projects?.find((p) => p.slug === selected) ?? null;

  if (error) return <ErrorNote error={error} onRetry={() => reload()} />;
  if (loading && !projects) return <div className="card"><Skeleton lines={6} /></div>;
  if (!projects || !graph) return null;

  return (
    <div className="stack">
      <ShowcaseNotice compact />
      <div className="layout-aside">
        <div className="stack">
          <EcosystemGraph nodes={graph.nodes} edges={graph.edges} signals={signals} onSignalDone={done} selected={selected} onSelect={setSelected} />
          <p className="small muted">
            Pulses appear only after a matching contract event has been confirmed on-chain and indexed. Keyboard: Tab to a project, Enter to select, + / − to zoom, 0 to reset. Drag the background to pan.
          </p>
        </div>
        <aside className="card side-panel" key={current?.slug ?? "none"} aria-live="polite" aria-label="Project details">
          {current ? <ProjectPanel p={current} /> : <p className="muted">Select a project in the graph.</p>}
        </aside>
      </div>
    </div>
  );
}

function ProjectPanel({ p }: { p: ProjectView }) {
  const visibleTeam = p.maintainers.some((m) => m.address);
  return (
    <div className="stack">
      <div>
        <div className="eyebrow">{p.label} · {p.kind === "LIBRARY" ? "Library" : "Application"}</div>
        <h2 style={{ marginBottom: "0.3rem" }}>{p.name}</h2>
        <p className="small muted" style={{ margin: 0 }}>{p.description}</p>
      </div>
      <dl className="kv">
        <dt>Repository</dt><dd>{p.repo} <span className="tag">Fictional</span></dd>
        <dt>Depends on</dt><dd>{p.dependencies.length ? p.dependencies.map((d) => `${d.label} ${d.versionRange}`).join(", ") : "Nothing in this ecosystem"}</dd>
        <dt>Used by</dt><dd>{p.dependents.length ? p.dependents.map((d) => d.label).join(", ") : "None"}</dd>
        <dt>Project key</dt><dd className="mono" title={p.onchainKey}>{p.onchainKey.slice(0, 18)}…</dd>
      </dl>
      <div>
        <h3 style={{ fontSize: "1.02rem" }}>Commitments</h3>
        {p.commitments.length === 0 ? <p className="small muted">No commitments on the current deployment.</p> : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }}>
            {p.commitments.map((c) => (
              <li key={c.id} className="row" style={{ justifyContent: "space-between" }}>
                <Link href={`/commitments/${c.id}`}>#{c.onchainId} {c.title}</Link>
                <span className="row" style={{ gap: "0.4rem" }}>
                  <span className="small muted">{formatTokens(c.amount)}</span>
                  <StatusBadge status={c.displayStatus} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 style={{ fontSize: "1.02rem" }}>Events</h3>
        {p.events.length === 0 ? <p className="small muted">No repository events reported for this project.</p> : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.6rem" }}>
            {p.events.map((e) => (
              <li key={e.id} className="small">
                <div className="row" style={{ gap: "0.4rem" }}>
                  <strong>v{e.version}</strong> {TRIGGER_LABELS[e.type as TriggerType]}
                  <span className="tag tag-sim">{e.source === "SIMULATED" ? "Simulated" : "Webhook"}</span>
                  <StatusBadge status={e.status} />
                </div>
                <div className="muted">{e.title} · {formatDateTime(e.createdAt)}</div>
                {e.txHash ? <div>Adapter transaction: <TxHash hash={e.txHash} /></div> : null}
                <div className="muted">Activated commitments: {e.matched.length ? e.matched.map((m) => `#${m}`).join(", ") : "none"}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 style={{ fontSize: "1.02rem" }}>Maintainers</h3>
        {visibleTeam ? (
          <ul className="small" style={{ paddingLeft: "1.1rem", margin: 0 }}>
            {p.maintainers.map((m, i) => <li key={i}>{m.name} ({m.role.toLowerCase()}) <Address value={m.address} /></li>)}
          </ul>
        ) : (
          <p className="small muted">{p.maintainers.length} team role(s). Names and addresses are visible to members of this project.</p>
        )}
      </div>
    </div>
  );
}
