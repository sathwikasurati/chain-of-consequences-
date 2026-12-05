"use client";
import { useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { useSession } from "@/lib/client/session";
import { Timeline, type TimelineItem } from "@/components/Timeline";
import { ErrorNote, Skeleton, EmptyState } from "@/components/ui";
import { ShowcaseNotice } from "@/components/ShowcaseNotice";

const LAYERS = [
  { key: "all", label: "Everything" },
  { key: "onchain", label: "On-chain only" },
  { key: "offchain", label: "Off-chain and simulated" },
] as const;

export function ActivityView() {
  const [layer, setLayer] = useState<(typeof LAYERS)[number]["key"]>("all");
  const { data, error, loading, reload } = useApi<{ items: TimelineItem[] }>(`/api/activity?layer=${layer}&limit=200`, { refreshMs: 5000 });
  const { config } = useSession();
  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <h1>Activity</h1>
          <p>Chronological execution history, newest first. On-chain entries come from confirmed contract events with their real transaction hash and block. Repository releases in this demo are simulated and labelled as such.</p>
        </div>
      </div>
      <ShowcaseNotice />
      <div className="filter-bar">
        <div className="seg" role="group" aria-label="Filter by layer">
          {LAYERS.map((l) => <button key={l.key} aria-pressed={layer === l.key} onClick={() => setLayer(l.key)}>{l.label}</button>)}
        </div>
        <span className="small muted">{config?.explorerUrl ? "Hashes link to the block explorer." : "Local chain: no public block explorer. Hashes can be checked against the local node."}</span>
      </div>
      {error ? <ErrorNote error={error} onRetry={() => reload()} /> : null}
      {loading && !data ? <div className="card"><Skeleton lines={6} /></div> : null}
      {data ? (
        <section className="card">
          {data.items.length ? <Timeline items={data.items} /> : <EmptyState title="No activity yet">Actions appear here as soon as they are recorded.</EmptyState>}
        </section>
      ) : null}
    </div>
  );
}
