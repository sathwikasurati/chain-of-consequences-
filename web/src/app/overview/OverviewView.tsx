"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { useSession } from "@/lib/client/session";
import { ErrorNote, Skeleton, EmptyState } from "@/components/ui";
import { Timeline, type TimelineItem } from "@/components/Timeline";
import { ShowcaseNotice } from "@/components/ShowcaseNotice";
import { formatTokens } from "@/lib/shared/format";

type Overview = {
  stats: {
    connectedProjects: number; totalCommitments: number; activeCommitments: number; waitingCommitments: number;
    completedCommitments: number; pendingApprovals: number; myPendingReviews: number;
    escrow: { totalEscrowed: string; contractBalance: string; registry: string; token: string } | null;
  };
  recent: TimelineItem[];
  chain: { ok: true; block: string } | { ok: false; reason: string };
};

const GUIDE_KEY = "coc.onboarding.dismissed";

export function OverviewView() {
  const { data, error, loading, reload } = useApi<Overview>("/api/overview", { refreshMs: 6000 });
  const { user, config, openSignIn } = useSession();
  const [showGuide, setShowGuide] = useState(false);
  useEffect(() => setShowGuide(localStorage.getItem(GUIDE_KEY) !== "1"), []);
  const isOwner = !!user?.memberships.some((m) => m.role === "OWNER");
  const isMaintainer = !!user?.memberships.some((m) => m.role === "MAINTAINER");

  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p>Live state of the ecosystem. Escrow figures are read directly from the contract; everything else comes from the indexed chain and the application database.</p>
        </div>
        <div className="row">
          <Link className="btn btn-primary" href="/commitments/new">Create commitment</Link>
          <Link className="btn btn-secondary" href="/ecosystem">View ecosystem</Link>
          {config?.demoMode ? <Link className="btn btn-gold" href="/demo">Start demo</Link> : null}
          {isMaintainer ? <Link className="btn btn-secondary" href="/review">Review pending approvals</Link> : null}
        </div>
      </div>

      <ShowcaseNotice />

      {data && !data.chain.ok && !config?.showcaseMode ? (
        data.chain.reason === "no-deployment" ? (
          <div className="alert alert-info" role="status" style={{ marginBottom: "1rem" }}>
            Neon PostgreSQL and Sepolia wallet authentication are active. Smart contracts are pending Sepolia deployment (awaiting testnet ETH funding), so on-chain escrow transactions are currently disabled.
          </div>
        ) : (
          <div className="alert alert-warn" role="alert" style={{ marginBottom: "1rem" }}>
            The blockchain node is not reachable ({data.chain.reason}). Figures may be out of date. Start the local stack and refresh.
          </div>
        )
      ) : null}

      {showGuide ? (
        <div className="card tint-ivory onboarding" style={{ marginBottom: "1.5rem" }}>
          <div className="card-head">
            <h2 style={{ fontSize: "1.2rem" }}>Getting started</h2>
            <button className="btn btn-ghost btn-sm" onClick={() => { localStorage.setItem(GUIDE_KEY, "1"); setShowGuide(false); }}>Dismiss</button>
          </div>
          <ol>
            <li><Link href="/ecosystem">Look at the ecosystem</Link> to see how Library A, Project B and Project C depend on each other.</li>
            <li>{user ? "You are signed in." : <><button className="btn btn-ghost btn-sm" style={{ padding: 0, minHeight: 0, color: "var(--gold-dark)", textDecoration: "underline" }} onClick={() => openSignIn()}>Sign in</button> with a wallet{config?.demoMode ? " or a labelled demo identity" : ""}.</>}</li>
            <li>A project owner <Link href="/commitments/new">creates a commitment</Link> and locks the reward in escrow.</li>
            <li>When the upstream event arrives, contributors submit migrations and the named maintainer approves one.</li>
            <li>Execution pays the contributor and can activate other projects&apos; commitments. Follow it in <Link href="/activity">Activity</Link>.</li>
          </ol>
        </div>
      ) : null}

      {error ? <ErrorNote error={error} onRetry={() => reload()} /> : null}
      {loading && !data ? <div className="card"><Skeleton lines={4} /></div> : null}
      {data ? (
        <>
          <div className="stat-grid" style={{ marginBottom: "1.5rem" }}>
            <Link className="stat" href="/ecosystem"><div className="stat-label">Connected projects</div><div className="stat-value">{data.stats.connectedProjects}</div><div className="stat-note">In the dependency graph</div></Link>
            <Link className="stat" href="/commitments?status=ACTIVE"><div className="stat-label">Active commitments</div><div className="stat-value">{data.stats.activeCommitments}</div><div className="stat-note">Triggered, awaiting work</div></Link>
            <Link className="stat" href="/commitments?status=FUNDED"><div className="stat-label">Funded, waiting</div><div className="stat-value">{data.stats.waitingCommitments}</div><div className="stat-note">Escrow locked, no trigger yet</div></Link>
            <Link className="stat" href={isMaintainer ? "/review" : "/commitments?status=ACTIVE"}><div className="stat-label">Pending approvals</div><div className="stat-value">{data.stats.pendingApprovals}</div><div className="stat-note">{isMaintainer ? `${data.stats.myPendingReviews} assigned to you` : "Submissions awaiting review"}</div></Link>
            <div className="stat"><div className="stat-label">Escrow balance</div><div className="stat-value" style={{ fontSize: "1.45rem" }}>{data.stats.escrow ? formatTokens(data.stats.escrow.totalEscrowed, false) : "Unavailable"}</div><div className="stat-note">tCOC held by the contract (on-chain)</div></div>
            <Link className="stat" href="/commitments?status=EXECUTED"><div className="stat-label">Completed</div><div className="stat-value">{data.stats.completedCommitments}</div><div className="stat-note">Executed and paid</div></Link>
          </div>
          <div className="layout-aside">
            <section className="card">
              <div className="card-head"><h2 style={{ fontSize: "1.25rem" }}>Recent activity</h2><Link href="/activity">Full history</Link></div>
              {data.recent.length ? <Timeline items={data.recent} /> : (
                <EmptyState title="No activity yet">Create the first commitment{config?.demoMode ? " or run the guided demo" : ""} to see the chain of events here.</EmptyState>
              )}
            </section>
            <aside className="stack">
              <section className="card tint-blue">
                <h2 style={{ fontSize: "1.15rem" }}>Where the money is</h2>
                <p className="small">Deposits are held by the CommitmentRegistry contract, not by this website or its operators. No administrator function can withdraw them.</p>
                {data.stats.escrow ? (
                  <dl className="kv small">
                    <dt>Recorded escrow</dt><dd>{formatTokens(data.stats.escrow.totalEscrowed)}</dd>
                    <dt>Contract balance</dt><dd>{formatTokens(data.stats.escrow.contractBalance)}</dd>
                    <dt>Contract</dt><dd className="mono">{data.stats.escrow.registry}</dd>
                  </dl>
                ) : <p className="small muted">Contract balance unavailable.</p>}
              </section>
              <section className="card">
                <h2 style={{ fontSize: "1.15rem" }}>Your role</h2>
                {user ? (
                  <p className="small">
                    {user.memberships.length ? user.memberships.map((m) => `${m.label} ${m.role.toLowerCase()}`).join(", ") : "Contributor: you can submit migrations for active commitments."}
                    {isOwner ? " You can create and fund commitments for your project." : ""}
                  </p>
                ) : <p className="small">Visitors can browse everything public. <button className="btn btn-secondary btn-sm" onClick={() => openSignIn()}>Sign in</button></p>}
                {data.chain.ok ? <p className="small muted" style={{ margin: 0 }}>Indexed up to block {data.chain.block}.</p> : null}
              </section>
            </aside>
          </div>
        </>
      ) : null}
    </div>
  );
}
