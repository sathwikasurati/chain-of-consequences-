"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { useSession } from "@/lib/client/session";
import { useToast } from "@/lib/client/toast";
import { api, announceChange, ApiClientError } from "@/lib/client/api";
import { runAction, type ActionBody } from "@/lib/client/tx";
import type { CommitmentView } from "@/lib/client/types";
import { StatusBadge, ErrorNote, Skeleton, TxHash, Address, Spinner, EmptyState } from "@/components/ui";
import { STATUS_HELP, SIMULATED_PR_PATTERN, isAllowedPrReference } from "@/lib/shared/domain";
import { formatDateTime, formatTokens } from "@/lib/shared/format";

type Submission = {
  id: string; status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string; contributorAddress: string; contributorName: string | null;
  isMine: boolean; restricted: boolean; prReference: string | null; prIsSimulated: boolean; description: string | null;
  rejectionReason: string | null; reviewedAt: string | null; reviewedBy: string | null; submissionHash: string;
};
type Detail = {
  commitment: CommitmentView;
  onCurrentDeployment: boolean;
  viewer: { isFunder: boolean; isOwner: boolean; isReviewer: boolean; isMaintainerAddress: boolean; signedIn: boolean };
  submissions: Submission[];
  transactions: { hash: string; action: string; status: string; from: string; blockNumber: string | null; gasUsed: string | null; viaDemoSigner: boolean; createdAt: string; explorerUrl: string | null; replacedBy: string | null; error: string | null }[];
  chainEvents: { name: string; txHash: string; blockNumber: string; logIndex: number; at: string; explorerUrl: string | null }[];
  escrow: { totalEscrowed: string; contractBalance: string; registry: string } | null;
};

const LIFECYCLE = ["CREATED", "FUNDED", "ACTIVE", "APPROVED", "EXECUTED"] as const;
const ACTION_LABELS: Record<string, string> = {
  createCommitment: "Create commitment", approveToken: "Token allowance", fundCommitment: "Deposit escrow", approveSubmission: "Maintainer approval",
  execute: "Execute payment", activateDependent: "Activate dependent", refund: "Refund", submitEvent: "Event adapter: submit event",
};

export function CommitmentDetail({ id }: { id: string }) {
  const { data, error, loading, reload } = useApi<Detail>(`/api/commitments/${id}`, { refreshMs: 5000 });
  const { user, config, openSignIn } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);

  if (error) return <div className="container page"><ErrorNote error={error.status === 404 ? "This commitment does not exist or is not visible to you." : error} onRetry={() => reload()} /></div>;
  if (loading && !data) return <div className="container page"><div className="card"><Skeleton lines={6} /></div></div>;
  if (!data) return null;
  const c = data.commitment;
  const v = data.viewer;

  async function act(key: string, bodies: ActionBody[], success: string) {
    if (!user || !config) return openSignIn();
    setBusy(key);
    setActionError(null);
    try {
      for (const b of bodies) await runAction(b, user, config, setStatus);
      toast("success", success);
      setFlash(true);
      setTimeout(() => setFlash(false), 1500);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
      setStatus(null);
      reload(true);
    }
  }

  const ds = c.displayStatus;
  const lifecycleIndex = LIFECYCLE.indexOf((c.status ?? "CREATED") as (typeof LIFECYCLE)[number]);

  return (
    <div className="container page">
      <nav className="small" aria-label="Breadcrumb" style={{ marginBottom: "0.75rem" }}><Link href="/commitments">Commitments</Link> / {c.onchainId ? `#${c.onchainId}` : "Pending"}</nav>
      <div className="page-head">
        <div>
          <div className="eyebrow">{c.project.label} · {c.project.name} · Commitment {c.onchainId ? `#${c.onchainId}` : "(not yet on-chain)"}</div>
          <h1>{c.title}</h1>
          <p>{STATUS_HELP[ds]}</p>
        </div>
        <div className={flash ? "flash-confirm" : undefined} style={{ borderRadius: 4 }}><StatusBadge status={ds} /></div>
      </div>
      {!data.onCurrentDeployment ? <div className="alert alert-warn" style={{ marginBottom: "1rem" }}>This commitment belongs to an older contract deployment.</div> : null}

      <div className="layout-aside">
        <div className="stack">
          <section className="card">
            <ol className="stepper" aria-label="Lifecycle">
              {LIFECYCLE.map((s, i) => (
                <li key={s} data-state={c.status === "REFUNDED" ? "todo" : i < lifecycleIndex || c.status === "EXECUTED" ? "done" : i === lifecycleIndex ? "current" : "todo"}>
                  <span>{i + 1}</span>{s.charAt(0) + s.slice(1).toLowerCase()}
                </li>
              ))}
            </ol>
            <div className="wit">
              <div className="wit-row when"><span className="wit-key">WHEN</span><span>
                {c.source ? <>{c.source.label} ({c.source.name}) publishes a <strong>{c.triggerLabel.toLowerCase()}</strong>, reported by the registered event adapter.</> : null}
                {c.parent ? <>Commitment <Link href={`/commitments/${c.parent.id}`}>#{c.parent.onchainId} {c.parent.title}</Link> is executed <StatusBadge status={c.parent.displayStatus} /></> : null}
              </span></div>
              <div className="wit-row if"><span className="wit-key">IF</span><span>{c.conditionText} <span className="muted">Approver: <Address value={c.maintainerAddress} /></span></span></div>
              <div className="wit-row then"><span className="wit-key">THEN</span><span>{c.actionText} <strong>{formatTokens(c.amount)}</strong>. <span className="muted">{c.recipientRule}</span></span></div>
            </div>
            {c.children.length ? (
              <p className="small" style={{ marginTop: "0.85rem", marginBottom: 0 }}>
                Executing this commitment activates: {c.children.map((k) => <span key={k.id}><Link href={`/commitments/${k.id}`}>#{k.onchainId} {k.title}</Link> <StatusBadge status={k.displayStatus} /> </span>)}
              </p>
            ) : null}
          </section>

          <SubmissionsSection detail={data} busy={busy} onApprove={(s) => act(`approve-${s}`, [{ action: "approveSubmission", submissionId: s }], "Approval confirmed on-chain. The payee is now fixed to this contributor.")} />

          <section className="card">
            <h2 style={{ fontSize: "1.2rem" }}>Transaction history</h2>
            {data.chainEvents.length === 0 && data.transactions.length === 0 ? <p className="muted small">No transactions yet.</p> : null}
            {data.chainEvents.length ? (
              <div className="table-wrap" style={{ marginBottom: "1rem" }}>
                <table className="data responsive">
                  <caption className="sr-only">Contract events for this commitment</caption>
                  <thead><tr><th>Contract event</th><th>Block</th><th>Time</th><th>Transaction</th></tr></thead>
                  <tbody>
                    {data.chainEvents.map((e) => (
                      <tr key={`${e.txHash}-${e.logIndex}`}>
                        <td data-label="Event">{e.name}</td><td data-label="Block">{e.blockNumber}</td>
                        <td data-label="Time">{formatDateTime(e.at)}</td><td data-label="Transaction"><TxHash hash={e.txHash} explorerUrl={e.explorerUrl} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {data.transactions.length ? (
              <div className="table-wrap">
                <table className="data responsive">
                  <caption className="sr-only">Transactions sent through this application</caption>
                  <thead><tr><th>Action</th><th>Status</th><th>Block</th><th>Gas used</th><th>Transaction</th></tr></thead>
                  <tbody>
                    {data.transactions.map((t) => (
                      <tr key={t.hash}>
                        <td data-label="Action">{ACTION_LABELS[t.action] ?? t.action}<div className="small muted">{t.viaDemoSigner ? "Signed by local demo identity" : "Signed in wallet"}</div></td>
                        <td data-label="Status"><StatusBadge status={t.status} />{t.error ? <div className="small" style={{ color: "var(--danger)" }}>{t.error}</div> : null}{t.replacedBy ? <div className="small">Replaced by {t.replacedBy.slice(0, 12)}…</div> : null}</td>
                        <td data-label="Block">{t.blockNumber ?? "Pending"}</td>
                        <td data-label="Gas used">{t.gasUsed ?? ""}</td>
                        <td data-label="Transaction"><TxHash hash={t.hash} explorerUrl={t.explorerUrl} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </div>

        <aside className="stack">
          <section className="card" aria-live="polite">
            <h2 style={{ fontSize: "1.15rem" }}>Next step</h2>
            <NextActions detail={data} busy={busy} act={act} signedIn={!!user} openSignIn={openSignIn} />
            {status ? <p className="small row" style={{ marginTop: "0.75rem" }}><Spinner /> {status}</p> : null}
            {actionError ? <div className="alert alert-error" role="alert" style={{ marginTop: "0.75rem" }}>{actionError}</div> : null}
          </section>
          <section className="card tint-blue">
            <h2 style={{ fontSize: "1.15rem" }}>Escrow</h2>
            <dl className="kv small">
              <dt>Amount</dt><dd>{formatTokens(c.amount)}</dd>
              <dt>Held</dt><dd>{["FUNDED", "ACTIVE", "APPROVED"].includes(c.status ?? "") ? "Locked in the contract" : c.status === "EXECUTED" ? "Paid to contributor" : c.status === "REFUNDED" ? "Returned to funder" : "Not deposited yet"}</dd>
              <dt>Contract</dt><dd className="mono">{data.escrow?.registry ?? config?.contracts?.registry}</dd>
              <dt>Funder</dt><dd><Address value={c.funderAddress} /></dd>
              <dt>Maintainer</dt><dd><Address value={c.maintainerAddress} /></dd>
              {c.contributorAddress ? <><dt>Approved payee</dt><dd><Address value={c.contributorAddress} /></dd></> : null}
              <dt>Deadline</dt><dd>{formatDateTime(c.deadline)}</dd>
              {c.activatedAt ? <><dt>Activated</dt><dd>{formatDateTime(c.activatedAt)}</dd></> : null}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}

function NextActions({ detail, busy, act, signedIn, openSignIn }: {
  detail: Detail; busy: string | null; signedIn: boolean; openSignIn: () => void;
  act: (key: string, bodies: ActionBody[], success: string) => void;
}) {
  const c = detail.commitment;
  const v = detail.viewer;
  const id = c.id;
  const b = (key: string, label: string, bodies: ActionBody[], success: string, kind = "btn-primary") => (
    <button className={`btn ${kind}`} disabled={!!busy} onClick={() => act(key, bodies, success)}>{busy === key ? <Spinner /> : null}{label}</button>
  );
  if (!signedIn) return <><p className="small">Sign in to take part. Visitors can follow every step.</p><button className="btn btn-primary" onClick={openSignIn}>Sign in</button></>;
  switch (c.displayStatus) {
    case "PENDING":
      return v.isFunder ? <><p className="small">The creation transaction has not been confirmed yet.</p>{b("create", "Submit to the blockchain", [{ action: "createCommitment", commitmentId: id }], "Commitment created on-chain.")}</> : <p className="small">Awaiting confirmation.</p>;
    case "CREATED":
      return v.isFunder ? <><p className="small">Deposit {formatTokens(c.amount)} into escrow. This needs a token allowance and a deposit transaction.</p>{b("fund", "Deposit escrow", [{ action: "approveToken", commitmentId: id }, { action: "fundCommitment", commitmentId: id }], "Escrow deposited and locked.")}</> : <p className="small">Waiting for the funder to deposit escrow.</p>;
    case "FUNDED":
      if (c.parent && c.parent.displayStatus === "EXECUTED") {
        return <><p className="small">The parent commitment has executed. Anyone can relay the activation; the contract checks the parent&apos;s state.</p>{b("activate", "Activate commitment", [{ action: "activateDependent", commitmentId: id }], "Dependent commitment activated.", "btn-secondary")}</>;
      }
      return <p className="small">Escrow is locked. Waiting for {c.source ? `${c.source.label}'s ${c.triggerLabel.toLowerCase()}` : `commitment #${c.parent?.onchainId} to execute`}.</p>;
    case "ACTIVE":
      if (v.isReviewer) return <p className="small">You are the approving maintainer. Review the submissions on this page.</p>;
      if (v.isOwner) return <p className="small">Active. Contributors can now submit migrations for the maintainer&apos;s review.</p>;
      return <p className="small">Active. Submit your migration in the Submissions section.</p>;
    case "APPROVED":
      return <><p className="small">Approved for <span className="mono">{c.contributorAddress}</span>. Anyone can trigger execution; the payee cannot be changed.</p>{b("execute", "Execute payment", [{ action: "execute", commitmentId: id }], "Executed. The contributor has been paid on-chain.")}</>;
    case "EXECUTED":
      return <p className="small">Done. The bounty was paid{c.children.length ? " and dependent commitments were activated in the same transaction" : ""}.</p>;
    case "EXPIRED":
      return v.isFunder && c.status !== "CREATED" ? <><p className="small">The deadline passed without execution. You can reclaim the escrow.</p>{b("refund", "Claim refund", [{ action: "refund", commitmentId: id }], "Escrow refunded to the funder.", "btn-secondary")}</> : <p className="small">Expired. Only the funder can reclaim the escrow.</p>;
    case "REFUNDED":
      return <p className="small">Closed. The escrow was returned to the funder.</p>;
  }
}

function SubmissionsSection({ detail, busy, onApprove }: { detail: Detail; busy: string | null; onApprove: (id: string) => void }) {
  const c = detail.commitment;
  const v = detail.viewer;
  const { user, openSignIn } = useSession();
  const toast = useToast();
  const [pr, setPr] = useState("");
  const [desc, setDesc] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const canSubmit = c.displayStatus === "ACTIVE" && !!user && !v.isOwner && !v.isReviewer && !v.isMaintainerAddress
    && !user.memberships.some((m) => m.projectId === c.project.id);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!isAllowedPrReference(pr.trim())) errors.pr = "Use a GitHub pull request URL, a GitLab merge request URL, or a simulated reference like SIM-PR-42.";
    if (desc.trim().length < 20) errors.desc = "Describe the migration in at least 20 characters.";
    setErrs(errors);
    if (Object.keys(errors).length) return;
    setSending(true);
    try {
      await api("/api/submissions", { body: { commitmentId: c.id, prReference: pr.trim(), description: desc.trim() } });
      toast("success", "Migration submitted for review.");
      setPr("");
      setDesc("");
      announceChange();
    } catch (e) {
      const err = e as ApiClientError;
      setErrs({ form: err.message });
    } finally {
      setSending(false);
    }
  }

  async function reject(id: string) {
    try {
      await api(`/api/submissions/${id}/reject`, { body: { reason } });
      toast("info", "Submission rejected. The commitment remains active.");
      setRejecting(null);
      setReason("");
      announceChange();
    } catch (e) {
      toast("error", (e as Error).message);
    }
  }

  return (
    <section className="card">
      <div className="card-head"><h2 style={{ fontSize: "1.2rem" }}>Submissions</h2><span className="small muted">Contributor work and maintainer reviews</span></div>
      {detail.submissions.length === 0 ? <EmptyState title="No submissions yet">{c.displayStatus === "ACTIVE" ? "The commitment is active and accepting migrations." : "Submissions open once the commitment is active."}</EmptyState> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.75rem" }}>
          {detail.submissions.map((s) => (
            <li key={s.id} className="card" style={{ boxShadow: "none", padding: "0.9rem 1rem" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div><strong>{s.contributorName ?? "Contributor"}</strong> <Address value={s.contributorAddress} />{s.isMine ? <span className="tag" style={{ marginLeft: 6 }}>You</span> : null}</div>
                <StatusBadge status={s.status} />
              </div>
              {s.restricted ? (
                <p className="small muted" style={{ margin: "0.4rem 0 0" }}>Details are visible to the contributor and the {c.project.label} team.</p>
              ) : (
                <div className="small" style={{ marginTop: "0.4rem" }}>
                  <div>
                    {s.prIsSimulated ? <><span className="tag tag-sim">Simulated PR</span> <span className="mono">{s.prReference}</span></> : (
                      <a href={s.prReference!} target="_blank" rel="noopener noreferrer nofollow">{s.prReference}</a>
                    )}
                  </div>
                  <p style={{ whiteSpace: "pre-wrap", margin: "0.35rem 0" }}>{s.description}</p>
                  {s.status === "REJECTED" && s.rejectionReason ? <div className="alert alert-warn">Reason for rejection: {s.rejectionReason}</div> : null}
                </div>
              )}
              <div className="small muted">Submitted {formatDateTime(s.createdAt)}{s.reviewedAt ? ` · Reviewed ${formatDateTime(s.reviewedAt)}${s.reviewedBy ? ` by ${s.reviewedBy}` : ""}` : ""} · Record hash <span className="mono" title={s.submissionHash}>{s.submissionHash.slice(0, 12)}…</span></div>
              {v.isReviewer && s.status === "PENDING" && c.displayStatus === "ACTIVE" ? (
                <div className="stack" style={{ marginTop: "0.75rem" }}>
                  <p className="small muted" style={{ margin: 0 }}>Approving records this contributor&apos;s address and the submission hash on-chain. The contract will pay only this address.</p>
                  {rejecting === s.id ? (
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor={`reason-${s.id}`}>Reason for rejection</label>
                      <textarea id={`reason-${s.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} style={{ minHeight: 70 }} />
                      <div className="row"><button className="btn btn-danger btn-sm" disabled={reason.trim().length < 5} onClick={() => reject(s.id)}>Confirm rejection</button><button className="btn btn-ghost btn-sm" onClick={() => setRejecting(null)}>Cancel</button></div>
                    </div>
                  ) : (
                    <div className="row">
                      <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => onApprove(s.id)}>{busy === `approve-${s.id}` ? <Spinner /> : null}Approve migration</button>
                      <button className="btn btn-danger btn-sm" onClick={() => setRejecting(s.id)}>Reject</button>
                    </div>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {c.displayStatus === "ACTIVE" ? (
        <div style={{ marginTop: "1rem" }}>
          <hr className="divider" />
          {!user ? <p className="small">To submit a migration, <button className="btn btn-secondary btn-sm" onClick={() => openSignIn()}>sign in</button></p> : !canSubmit ? (
            <p className="small muted">Members of {c.project.label} cannot submit for their own bounty.</p>
          ) : (
            <form onSubmit={submit} noValidate>
              <h3 style={{ fontSize: "1.05rem" }}>Submit a migration</h3>
              {errs.form ? <div className="alert alert-error" role="alert" style={{ marginBottom: "0.75rem" }}>{errs.form}</div> : null}
              <div className="field">
                <label htmlFor="pr">Pull request</label>
                <input id="pr" type="text" value={pr} onChange={(e) => setPr(e.target.value)} placeholder="https://github.com/owner/repo/pull/123 or SIM-PR-42" maxLength={200} aria-invalid={!!errs.pr || undefined} aria-describedby="pr-hint" />
                <span className="hint" id="pr-hint">{SIMULATED_PR_PATTERN.test(pr.trim()) ? "This will be recorded as a simulated pull request reference." : "Links are shown to reviewers but never fetched by the server."}</span>
                {errs.pr ? <span className="error">{errs.pr}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="desc">What did you change?</label>
                <textarea id="desc" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={2000} aria-invalid={!!errs.desc || undefined} />
                {errs.desc ? <span className="error">{errs.desc}</span> : null}
              </div>
              <div className="field">
                <span className="label">Payout address</span>
                <span className="mono small">{user.address}</span>
                <span className="hint">Your signed-in wallet. The maintainer&apos;s approval binds payment to this address.</span>
              </div>
              <button className="btn btn-primary" disabled={sending}>{sending ? <Spinner /> : null}Submit for review</button>
            </form>
          )}
        </div>
      ) : null}
    </section>
  );
}
