"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { useSession } from "@/lib/client/session";
import { useToast } from "@/lib/client/toast";
import { api, announceChange } from "@/lib/client/api";
import { StatusBadge, ErrorNote, Skeleton } from "@/components/ui";
import { formatEth, formatTokens, formatDateTime } from "@/lib/shared/format";

type Me = {
  user: { address: string; displayName: string | null; isDemo: boolean; memberships: { label: string; role: string }[] };
  activeSessions: number;
  submissions: { id: string; status: string; prUrl: string; rejectionReason: string | null; createdAt: string; commitment: { id: string; onchainId: number | null; title: string } }[];
  balance: { token: string; eth: string } | null;
};

export function AccountView() {
  const { user, config, openSignIn, refresh } = useSession();
  const { data, error, loading } = useApi<Me>(user ? "/api/me" : null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (config?.showcaseMode) {
    return (
      <div className="container page">
        <h1>My account</h1>
        <div className="card stack">
          <div className="eyebrow">Local-only feature</div>
          <p className="muted" style={{ margin: 0 }}>
            Wallet sign-in, session management, and local test-token faucet controls are disabled in this public showcase.
          </p>
          <div>
            <Link className="btn btn-gold" href="/#chocolate-chain">Play Chocolate Chain mini-game</Link>
          </div>
        </div>
      </div>
    );
  }
  if (!user) {
    return <div className="container page"><h1>My account</h1><button className="btn btn-primary" onClick={() => openSignIn()}>Sign in</button></div>;
  }
  return (
    <div className="container page">
      <div className="page-head"><div><h1>My account</h1><p>Only you can see this page. We store your wallet address, a display name for demo identities, your submissions and session records.</p></div></div>
      {error ? <ErrorNote error={error} /> : null}
      {loading || !data ? <div className="card"><Skeleton /></div> : (
        <div className="grid-2">
          <section className="card stack">
            <h2 style={{ fontSize: "1.2rem" }}>Identity</h2>
            <dl className="kv small">
              <dt>Address</dt><dd className="mono">{data.user.address}</dd>
              <dt>Type</dt><dd>{data.user.isDemo ? "Local demo identity" : "Wallet (Sign-In with Ethereum)"}</dd>
              <dt>Roles</dt><dd>{data.user.memberships.length ? data.user.memberships.map((m) => `${m.label} ${m.role.toLowerCase()}`).join(", ") : "Contributor"}</dd>
              <dt>Balances</dt><dd>{data.balance ? `${formatTokens(data.balance.token)} · ${formatEth(data.balance.eth)}` : config?.contracts ? "Unavailable" : "Pending Sepolia contract deployment"}</dd>
              <dt>Active sessions</dt><dd>{data.activeSessions}</dd>
            </dl>
            <div className="row">
              <button className="btn btn-secondary btn-sm" disabled={busy} onClick={async () => {
                setBusy(true);
                try { await api("/api/auth/logout-all", { method: "POST" }); toast("info", "All sessions signed out."); await refresh(); announceChange(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
              }}>Sign out everywhere</button>
              {config?.demoMode && !data.user.isDemo ? (
                <button className="btn btn-gold btn-sm" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await api("/api/demo/faucet", { method: "POST" }); toast("success", "Local test ETH and 200 tCOC sent to your wallet."); announceChange(); } catch (e) { toast("error", (e as Error).message); } finally { setBusy(false); }
                }}>Get local test funds</button>
              ) : null}
            </div>
          </section>
          <section className="card">
            <h2 style={{ fontSize: "1.2rem" }}>My submissions</h2>
            {data.submissions.length === 0 ? <p className="small muted">You have not submitted any migrations.</p> : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.6rem" }}>
                {data.submissions.map((s) => (
                  <li key={s.id} className="small">
                    <div className="row" style={{ justifyContent: "space-between" }}><Link href={`/commitments/${s.commitment.id}`}>#{s.commitment.onchainId} {s.commitment.title}</Link><StatusBadge status={s.status} /></div>
                    <div className="muted">{s.prUrl} · {formatDateTime(s.createdAt)}</div>
                    {s.rejectionReason ? <div>Reason: {s.rejectionReason}</div> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
