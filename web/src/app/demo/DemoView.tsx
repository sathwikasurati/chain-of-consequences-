"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { useSession } from "@/lib/client/session";
import { useToast } from "@/lib/client/toast";
import { api, announceChange } from "@/lib/client/api";
import { runAction } from "@/lib/client/tx";
import { buildGraph, useChainSignals, type ProjectView } from "@/lib/client/graph";
import { EcosystemGraph } from "@/components/EcosystemGraph";
import { StatusBadge, Spinner, ErrorNote, TxHash } from "@/components/ui";
import type { DisplayStatus } from "@/lib/shared/domain";
import { formatTokens, shortAddress } from "@/lib/shared/format";
import type { SessionUser } from "@/lib/client/session";

type Brief = { id: string; onchainId: number | null; title: string; amount: string; status: string | null; displayStatus: DisplayStatus; contributorAddress: string | null } | null;
type Status = {
  b: Brief; c: Brief;
  event: { id: string; version: string; status: string; txHash: string | null; matched: number[]; source: string } | null;
  submissions: { id: string; status: string; contributorAddress: string; prReference: string }[];
  balances: Record<string, string | null>;
  escrow: { total: string; held: string } | null;
  personas: { key: string; name: string; title: string; address: string }[];
};
type Probe = { title: string; results: { layer: string; outcome: string; message: string; revert?: string }[] };

const ORDER = ["CREATED", "FUNDED", "ACTIVE", "APPROVED", "EXECUTED"];
const atLeast = (b: Brief, s: string) => !!b?.status && ORDER.indexOf(b.status) >= ORDER.indexOf(s);

export function DemoView() {
  const { config, user, signInDemo, refresh } = useSession();
  const toast = useToast();
  const { data: st, error, reload } = useApi<Status>(config?.demoMode ? "/api/demo/status" : null, { refreshMs: 4000 });
  const { data: projData } = useApi<{ projects: ProjectView[] }>("/api/projects", { refreshMs: 4000 });
  const projects = projData?.projects ?? null;
  const graph = useMemo(() => (projects ? buildGraph(projects) : null), [projects]);
  const { signals, done } = useChainSignals(projects);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [probe, setProbe] = useState<Probe | null>(null);

  if (config && !config.demoMode) {
    return (
      <div className="card stack">
        <div className="eyebrow">Local-only feature</div>
        <h2 style={{ fontSize: "1.25rem", margin: 0 }}>Guided blockchain demo is disabled in the public deployment</h2>
        <p className="muted" style={{ margin: 0 }}>
          Demo Mode sends live transactions to a local Hardhat blockchain using disposable local keys and includes
          privileged demo login, faucet, and reset controls. For security, these endpoints are strictly disabled on
          public deployments.
        </p>
        <div className="row">
          <Link className="btn btn-gold" href="/#chocolate-chain">Play Chocolate Chain mini-game</Link>
          <Link className="btn btn-secondary" href="/ecosystem">View Ecosystem Topology</Link>
        </div>
      </div>
    );
  }
  if (error) return <ErrorNote error={error} onRetry={() => reload()} />;
  if (!st || !config) return <div className="card"><Spinner /> Loading the demo state from the chain…</div>;

  const name = (k: string) => st.personas.find((p) => p.key === k)?.name ?? k;
  const addr = (k: string) => st.personas.find((p) => p.key === k)?.address ?? "";

  async function as(persona: string): Promise<SessionUser> {
    if (user?.address !== addr(persona)) {
      setProgress(`Signing in as ${name(persona)} (demo identity)…`);
      await signInDemo(persona);
    }
    const s = await api<{ user: SessionUser }>("/api/auth/session");
    return s.user;
  }

  async function step(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setStepError(null);
    try {
      const hash = await fn();
      if (hash) setLastTx(hash);
      announceChange();
    } catch (e) {
      setStepError((e as Error).message);
    } finally {
      // Re-enable the buttons only after the fresh on-chain state has loaded, so the
      // next step never runs against stale data.
      setProgress("Refreshing the on-chain state…");
      await refresh();
      await reload(true);
      setProgress(null);
      setBusy(null);
    }
  }

  const deadline = () => new Date(Date.now() + 14 * 86_400_000).toISOString();
  const nextVersion = () => {
    if (!st.event) return "2.4.1";
    const [maj, min, pat] = st.event.version.split(".").map(Number);
    return `${maj}.${min}.${pat + 1}`;
  };

  const steps = [
    {
      key: "createB", who: "b-owner", title: "Project B creates a conditional commitment",
      body: "WHEN Library A publishes a critical release, IF Priya (Project B maintainer) approves a migration, THEN pay 100 tCOC.",
      done: !!st.b, run: () => step("createB", async () => {
        const u = await as("b-owner");
        setProgress("Saving the commitment details…");
        const r = await api<{ id: string }>("/api/commitments", {
          body: {
            projectSlug: "project-b", title: "Migrate Harbour Market off the vulnerable Keystone Auth release", triggerType: "CRITICAL_RELEASE",
            sourceProjectSlug: "library-a", parentCommitmentId: null,
            conditionText: "A contributor submits a migration pull request and Priya Raman (Project B maintainer) approves it before the deadline.",
            actionText: "Release the escrowed bounty to the approved contributor for upgrading Harbour Market to the patched Keystone Auth.",
            recipientRule: "The contributor whose migration pull request is approved by the named maintainer.",
            maintainerAddress: addr("b-maintainer"), amount: "100", deadline: deadline(),
          },
        });
        return (await runAction({ action: "createCommitment", commitmentId: r.id }, u, config, setProgress)).hash;
      }),
    },
    {
      key: "fundB", who: "b-owner", title: "Project B deposits 100 tCOC into escrow",
      body: "Two real transactions: a token allowance, then the deposit. The contract now holds the funds.",
      done: atLeast(st.b, "FUNDED"), run: () => step("fundB", async () => {
        const u = await as("b-owner");
        await runAction({ action: "approveToken", commitmentId: st.b!.id }, u, config, setProgress);
        return (await runAction({ action: "fundCommitment", commitmentId: st.b!.id }, u, config, setProgress)).hash;
      }),
    },
    {
      key: "createC", who: "c-owner", title: "Project C creates and funds its own dependent commitment",
      body: "WHEN Project B's commitment is executed, IF Kwame (Project C maintainer) approves, THEN pay 60 tCOC from Project C's own escrow.",
      done: atLeast(st.c, "FUNDED"), run: () => step("createC", async () => {
        const u = await as("c-owner");
        let id = st.c?.id;
        if (!id) {
          setProgress("Saving the commitment details…");
          const r = await api<{ id: string }>("/api/commitments", {
            body: {
              projectSlug: "project-c", title: "Follow-on migration for Campus Portal", triggerType: "COMMITMENT_EXECUTED",
              sourceProjectSlug: null, parentCommitmentId: st.b!.id,
              conditionText: "A contributor ports the approved Project B migration to Campus Portal and Kwame Mensah (Project C maintainer) approves it.",
              actionText: "Release the escrowed bounty to the approved contributor for migrating Campus Portal to the patched Keystone Auth.",
              recipientRule: "The contributor whose migration pull request is approved by the named maintainer.",
              maintainerAddress: addr("c-maintainer"), amount: "60", deadline: deadline(),
            },
          });
          id = r.id;
          await runAction({ action: "createCommitment", commitmentId: id }, u, config, setProgress);
        }
        await runAction({ action: "approveToken", commitmentId: id }, u, config, setProgress);
        return (await runAction({ action: "fundCommitment", commitmentId: id }, u, config, setProgress)).hash;
      }),
    },
    {
      key: "event", who: "lib-a-maintainer", title: "Library A publishes a critical release (simulated)",
      body: "A simulated repository event. The authorised event adapter then submits it on-chain with its own key, which activates Project B's commitment.",
      done: atLeast(st.b, "ACTIVE"), run: () => step("event", async () => {
        await as("lib-a-maintainer");
        setProgress("Publishing the simulated release and waiting for the adapter's transaction…");
        const r = await api<{ event: { txHash: string | null } }>("/api/events", {
          body: { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: nextVersion(), title: "Session token validation bypass fixed", advisoryId: "SIM-ADV-101", idempotencyKey: crypto.randomUUID() },
        });
        return r.event.txHash ?? undefined;
      }),
    },
    {
      key: "submit", who: "contributor", title: "A contributor submits migration details",
      body: "Arjun submits a clearly labelled simulated pull request reference. This is an off-chain record linked to the commitment.",
      done: st.submissions.length > 0 || atLeast(st.b, "APPROVED"), run: () => step("submit", async () => {
        await as("contributor");
        setProgress("Recording the submission…");
        await api("/api/submissions", {
          body: { commitmentId: st.b!.id, prReference: `SIM-PR-${Math.floor(100 + Math.random() * 900)}`, description: "Upgrades Keystone Auth to the patched release, rotates session signing keys and updates the checkout login flow tests." },
        });
      }),
    },
    {
      key: "approve", who: "b-maintainer", title: "The authorised maintainer reviews and approves",
      body: "Priya approves on-chain. The contract checks she is this commitment's maintainer and binds payment to Arjun's address.",
      done: atLeast(st.b, "APPROVED"), run: () => step("approve", async () => {
        const u = await as("b-maintainer");
        const s = st.submissions.find((x) => x.status === "PENDING");
        if (!s) throw new Error("There is no pending submission to approve.");
        return (await runAction({ action: "approveSubmission", submissionId: s.id }, u, config, setProgress)).hash;
      }),
    },
    {
      key: "execute", who: "contributor", title: "Execute: pay the contributor and trigger Project C",
      body: "One transaction: the contract verifies state, approval and deadline, pays 100 tCOC to Arjun, emits CommitmentExecuted and activates Project C's commitment.",
      done: atLeast(st.b, "EXECUTED"), run: () => step("execute", async () => {
        const u = await as("contributor");
        return (await runAction({ action: "execute", commitmentId: st.b!.id }, u, config, setProgress)).hash;
      }),
    },
  ];
  const current = steps.findIndex((s) => !s.done);
  const finished = current === -1;

  async function runProbe(p: string) {
    setBusy(`probe-${p}`);
    try {
      setProbe(await api<Probe>("/api/demo/probe", { body: { probe: p } }));
    } catch (e) {
      setProbe({ title: "Could not run this check yet", results: [{ layer: "", outcome: "info", message: (e as Error).message }] });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ display: "grid", gap: "1.5rem" }}>
      <div className="layout-aside">
        <section className="card">
          <div className="card-head">
            <h2 style={{ fontSize: "1.25rem" }}>Scenario</h2>
            <span className="small muted">{finished ? "Complete" : `Step ${current + 1} of ${steps.length}`}</span>
          </div>
          <ol className="demo-steps">
            {steps.map((s, i) => (
              <li key={s.key} className="demo-step" data-state={s.done ? "done" : i === current ? "current" : "todo"}>
                <span className="n">{s.done ? <svg width="12" height="12" viewBox="0 0 12 12" aria-label="Done"><path d="M2 6.5 5 9.2 10 3" stroke="currentColor" strokeWidth="1.8" fill="none" /></svg> : i + 1}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                  <p>Acting as <strong>{name(s.who)}</strong> <span className="tag tag-sim">Demo identity</span></p>
                </div>
                <div>
                  {s.done ? <span className="small muted">Done</span> : i === current ? (
                    <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={s.run}>{busy === s.key ? <Spinner /> : null}Run step</button>
                  ) : <span className="small muted">Waiting</span>}
                </div>
              </li>
            ))}
          </ol>
          {progress ? <p className="small row" style={{ marginTop: "0.75rem" }} aria-live="polite"><Spinner /> {progress}</p> : null}
          {stepError ? <div className="alert alert-error" role="alert" style={{ marginTop: "0.75rem" }}>{stepError}</div> : null}
          {lastTx && !busy ? <p className="small" style={{ marginTop: "0.75rem" }}>Last confirmed transaction: <TxHash hash={lastTx} /></p> : null}
          {finished ? (
            <div className="alert alert-success" style={{ marginTop: "1rem" }}>
              <div>
                <p><strong>The chain reaction is complete.</strong> Arjun was paid from Project B&apos;s escrow and Project C&apos;s independently funded commitment is now active, all on-chain.</p>
                <div className="row">
                  <Link className="btn btn-primary btn-sm" href="/activity">See the full execution history</Link>
                  {st.b ? <Link className="btn btn-secondary btn-sm" href={`/commitments/${st.b.id}`}>Project B&apos;s commitment</Link> : null}
                  {st.c ? <Link className="btn btn-secondary btn-sm" href={`/commitments/${st.c.id}`}>Project C&apos;s commitment</Link> : null}
                </div>
              </div>
            </div>
          ) : null}
        </section>
        <aside className="stack">
          <section className="card tint-blue">
            <h2 style={{ fontSize: "1.15rem" }}>Live on-chain state</h2>
            <dl className="kv small">
              <dt>Project B</dt><dd>{st.b ? <>#{st.b.onchainId} <StatusBadge status={st.b.displayStatus} /></> : "No commitment"}</dd>
              <dt>Project C</dt><dd>{st.c ? <>#{st.c.onchainId} <StatusBadge status={st.c.displayStatus} /></> : "No commitment"}</dd>
              <dt>Escrow held</dt><dd>{st.escrow ? formatTokens(st.escrow.held) : "Unavailable"}</dd>
              <dt>Arjun (contributor)</dt><dd>{formatTokens(st.balances.contributor ?? "0")}</dd>
              <dt>Project B owner</dt><dd>{formatTokens(st.balances["b-owner"] ?? "0")}</dd>
              <dt>Project C owner</dt><dd>{formatTokens(st.balances["c-owner"] ?? "0")}</dd>
              <dt>Library A event</dt><dd>{st.event ? <>v{st.event.version} <StatusBadge status={st.event.status} /></> : "None yet"}</dd>
            </dl>
            <p className="small muted" style={{ margin: 0 }}>Balances are read from the token contract on every refresh.</p>
          </section>
          <section className="card">
            <h2 style={{ fontSize: "1.15rem" }}>Signed in as</h2>
            <p className="small" style={{ margin: 0 }}>{user ? <>{user.displayName} <span className="mono">{shortAddress(user.address)}</span></> : "Nobody yet. Each step signs in the right identity."}</p>
          </section>
        </aside>
      </div>

      {graph ? (
        <section>
          <h2 style={{ fontSize: "1.25rem" }}>Chain reaction</h2>
          <p className="small muted">A gold pulse travels from Library A when the event is confirmed on-chain. A green pulse travels from Project B to Project C only after the execution transaction is confirmed.</p>
          <EcosystemGraph nodes={graph.nodes} edges={graph.edges} signals={signals} onSignalDone={done} compact title="Demo chain reaction" />
        </section>
      ) : null}

      <section className="card">
        <div className="card-head"><h2 style={{ fontSize: "1.25rem" }}>Try an invalid action</h2><span className="small muted">Simulated calls against the real contract. Nothing changes on-chain.</span></div>
        <div className="row">
          <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => runProbe("unauthorisedApproval")}>Project C maintainer approves Project B&apos;s bounty</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => runProbe("replayEvent")}>Replay Library A&apos;s event</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => runProbe("fakeEventAdapter")}>Unregistered address submits an event</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => runProbe("duplicateExecution")}>Execute Project B&apos;s commitment again</button>
        </div>
        {probe ? (
          <div style={{ marginTop: "1rem" }} aria-live="polite">
            <h3 style={{ fontSize: "1.02rem" }}>{probe.title}</h3>
            {probe.results.map((r, i) => (
              <div key={i} className={`probe-result ${r.outcome === "allowed" ? "allowed" : ""}`}>
                {r.layer ? <strong>{r.layer}: {r.outcome === "rejected" ? "Rejected" : r.outcome === "allowed" ? "Would be allowed" : ""}</strong> : null}
                <div>{r.message}{r.revert ? <> <span className="mono">({r.revert})</span></> : null}</div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <details className="card">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Developer tools (local chain only)</summary>
        <p className="small" style={{ marginTop: "0.75rem" }}>Reset reverts the local Hardhat chain to the snapshot taken right after deployment and clears the demo&apos;s chain-linked database records. Users and projects are kept. This endpoint does not exist outside local Demo Mode.</p>
        <button className="btn btn-danger btn-sm" disabled={!!busy} onClick={async () => {
          if (!window.confirm("Reset the local demo? All local commitments and transactions will be discarded.")) return;
          setBusy("reset");
          try { await api("/api/demo/reset", { method: "POST" }); setLastTx(null); setProbe(null); setStepError(null); await reload(true); announceChange(); toast("success", "Local demo reset to the freshly deployed state."); }
          catch (e) { toast("error", (e as Error).message); }
          finally { setBusy(null); }
        }}>{busy === "reset" ? <Spinner /> : null}Reset local demo</button>
      </details>
    </div>
  );
}
