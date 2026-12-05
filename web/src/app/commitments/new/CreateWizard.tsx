"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { useSession } from "@/lib/client/session";
import { useToast } from "@/lib/client/toast";
import { api, ApiClientError } from "@/lib/client/api";
import { runAction } from "@/lib/client/tx";
import type { ProjectView } from "@/lib/client/graph";
import type { CommitmentView } from "@/lib/client/types";
import { createCommitmentSchema } from "@/lib/shared/schemas";
import { TRIGGER_LABELS, TOKEN_SYMBOL, type TriggerType } from "@/lib/shared/domain";
import { formatDateTime, shortAddress } from "@/lib/shared/format";
import { ErrorNote, Skeleton, Spinner, StatusBadge } from "@/components/ui";

const STEPS = ["Project", "When", "If", "Then", "Review and fund"];
const TRIGGER_HELP: Record<TriggerType, string> = {
  CRITICAL_RELEASE: "The dependency publishes a release marked critical.",
  SECURITY_VULNERABILITY: "A security advisory is published for the dependency.",
  BREAKING_RELEASE: "The dependency ships a breaking major release.",
  COMMITMENT_EXECUTED: "Another project's commitment is executed (a chain reaction).",
};

function defaultDeadline() {
  const d = new Date(Date.now() + 14 * 86_400_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Progress = { label: string; state: "todo" | "doing" | "done" | "error"; hash?: string };

export function CreateWizard() {
  const router = useRouter();
  const toast = useToast();
  const { user, config, loading: sessionLoading, openSignIn } = useSession();
  const { data: projData, error: projError } = useApi<{ projects: ProjectView[] }>("/api/projects");
  const { data: openData } = useApi<{ commitments: CommitmentView[] }>("/api/commitments?status=ALL");
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    projectSlug: "", title: "", triggerType: "CRITICAL_RELEASE" as TriggerType, sourceProjectSlug: "", parentCommitmentId: "",
    conditionText: "", actionText: "", recipientRule: "The contributor whose migration pull request is approved by the named maintainer.",
    maintainerAddress: "", amount: "100", deadline: defaultDeadline(),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<Progress[] | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const projects = projData?.projects ?? [];
  const ownedSlugs = new Set(user?.memberships.filter((m) => m.role === "OWNER").map((m) => m.slug));
  const project = projects.find((p) => p.slug === form.projectSlug);
  const maintainers = project?.maintainers.filter((m) => m.role === "MAINTAINER" && m.address) ?? [];
  const parentOptions = useMemo(
    () => (openData?.commitments ?? []).filter((c) => c.project.slug !== form.projectSlug && ["CREATED", "FUNDED", "ACTIVE", "APPROVED"].includes(c.displayStatus)),
    [openData, form.projectSlug],
  );
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // Sensible defaults once a project is chosen.
  useEffect(() => {
    if (!project) return;
    setForm((f) => ({
      ...f,
      sourceProjectSlug: f.sourceProjectSlug || project.dependencies[0]?.slug || "",
      maintainerAddress: f.maintainerAddress || maintainers[0]?.address || "",
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.slug]);

  useEffect(() => {
    const dep = projects.find((p) => p.slug === form.sourceProjectSlug);
    const parent = parentOptions.find((c) => c.id === form.parentCommitmentId);
    const who = maintainers.find((m) => m.address === form.maintainerAddress)?.name ?? "the named maintainer";
    setForm((f) => ({
      ...f,
      title: f.title && !f.title.startsWith("Migration bounty:") && !f.title.startsWith("Follow-on migration:") ? f.title
        : f.triggerType === "COMMITMENT_EXECUTED" ? `Follow-on migration: after commitment #${parent?.onchainId ?? "?"}` : `Migration bounty: ${dep?.label ?? "dependency"} ${TRIGGER_LABELS[f.triggerType].toLowerCase()}`,
      conditionText: f.conditionText && !f.conditionText.startsWith("A contributor submits") ? f.conditionText
        : `A contributor submits a migration pull request and ${who} approves it before the deadline.`,
      actionText: f.actionText && !f.actionText.startsWith("Release the escrowed") ? f.actionText
        : f.triggerType === "COMMITMENT_EXECUTED" ? "Release the escrowed bounty to the approved contributor for migrating this project too."
        : `Release the escrowed bounty to the approved contributor for migrating off the affected ${dep?.label ?? "dependency"} version.`,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.triggerType, form.sourceProjectSlug, form.parentCommitmentId, form.maintainerAddress, form.projectSlug]);

  function payload() {
    return {
      projectSlug: form.projectSlug, title: form.title, triggerType: form.triggerType,
      sourceProjectSlug: form.triggerType === "COMMITMENT_EXECUTED" ? null : form.sourceProjectSlug || null,
      parentCommitmentId: form.triggerType === "COMMITMENT_EXECUTED" ? form.parentCommitmentId || null : null,
      conditionText: form.conditionText, actionText: form.actionText, recipientRule: form.recipientRule,
      maintainerAddress: form.maintainerAddress, amount: form.amount,
      deadline: form.deadline ? new Date(form.deadline).toISOString() : "",
    };
  }

  const STEP_FIELDS: string[][] = [
    ["projectSlug"], ["triggerType", "sourceProjectSlug", "parentCommitmentId"], ["conditionText", "maintainerAddress"],
    ["amount", "deadline", "actionText", "recipientRule", "title"], [],
  ];

  function validate(upTo: number): boolean {
    const res = createCommitmentSchema.safeParse(payload());
    const errs: Record<string, string> = {};
    if (!form.projectSlug) errs.projectSlug = "Choose the funding project.";
    if (!res.success) for (const i of res.error.issues) errs[String(i.path[0])] ??= i.message;
    const relevant = Object.fromEntries(Object.entries(errs).filter(([k]) => STEP_FIELDS.slice(0, upTo + 1).flat().includes(k)));
    setErrors(relevant);
    return Object.keys(relevant).length === 0;
  }

  const next = () => validate(step) && setStep((s) => Math.min(s + 1, 4));

  async function submit() {
    if (!user || !config || !validate(4)) return;
    setBusy(true);
    setFailure(null);
    const steps: Progress[] = [
      { label: "Save details and create the commitment on-chain", state: "todo" },
      { label: `Allow the contract to take exactly ${form.amount} ${TOKEN_SYMBOL}`, state: "todo" },
      { label: "Deposit the escrow", state: "todo" },
    ];
    const mark = (i: number, state: Progress["state"], hash?: string) => {
      steps[i] = { ...steps[i], state, hash: hash ?? steps[i].hash };
      setProgress([...steps]);
    };
    setProgress([...steps]);
    let i = 0;
    let id = draftId;
    try {
      mark(0, "doing");
      if (!id) {
        const r = await api<{ id: string }>("/api/commitments", { body: payload() });
        id = r.id;
        setDraftId(id);
      }
      const created = await runAction({ action: "createCommitment", commitmentId: id }, user, config);
      mark(0, "done", created.hash);
      i = 1;
      mark(1, "doing");
      const approved = await runAction({ action: "approveToken", commitmentId: id }, user, config);
      mark(1, "done", approved.hash);
      i = 2;
      mark(2, "doing");
      const funded = await runAction({ action: "fundCommitment", commitmentId: id }, user, config);
      mark(2, "done", funded.hash);
      toast("success", "Commitment created and escrow funded on-chain.");
      router.push(`/commitments/${id}`);
    } catch (e) {
      mark(i, "error");
      const err = e as ApiClientError;
      if (err.details?.fields) setErrors(Object.fromEntries(err.details.fields.map((f) => [f.path, f.message])));
      setFailure(err.message);
      if (i > 0 && id) {
        setFailure(`${err.message} The commitment exists on-chain; finish funding from its page.`);
        router.push(`/commitments/${id}`);
      }
    } finally {
      setBusy(false);
    }
  }

  if (sessionLoading || (!projData && !projError)) return <div className="card"><Skeleton lines={5} /></div>;
  if (projError) return <ErrorNote error={projError} />;
  if (config?.showcaseMode) {
    return (
      <div className="card stack">
        <div className="eyebrow">Local-only feature</div>
        <h2>Creating and funding commitments requires the local blockchain</h2>
        <p className="muted">
          Locking escrow and deploying conditional commitments runs against the local Hardhat smart contract and PostgreSQL backend.
          In this public showcase, on-chain write actions are disabled.
        </p>
        <div className="row">
          <Link className="btn btn-gold" href="/#chocolate-chain">Play Chocolate Chain mini-game</Link>
          <Link className="btn btn-secondary" href="/ecosystem">View Ecosystem Topology</Link>
        </div>
      </div>
    );
  }
  if (config && !config.showcaseMode && !config.contracts) {
    return (
      <div className="card stack">
        <div className="eyebrow">Contracts pending Sepolia deployment</div>
        <h2>On-chain commitment creation is temporarily disabled</h2>
        <p className="muted">
          PostgreSQL and wallet sign-in are active, while smart-contract transactions remain disabled until the Sepolia contracts are funded and deployed.
        </p>
        <div className="row">
          <Link className="btn btn-secondary" href="/ecosystem">View Ecosystem</Link>
          <Link className="btn btn-gold" href="/#chocolate-chain">Play Chocolate Chain mini-game</Link>
        </div>
      </div>
    );
  }
  if (!user) {
    return (
      <div className="card stack">
        <h2>Sign in to create a commitment</h2>
        <p className="muted">Only a project&apos;s owner can lock escrow on its behalf. Sign in with the owner&apos;s wallet{config?.demoMode ? ", or use the Project B or Project C owner demo identity" : ""}.</p>
        <div><button className="btn btn-primary" onClick={() => openSignIn()}>Sign in</button></div>
      </div>
    );
  }
  if (ownedSlugs.size === 0) {
    return (
      <div className="alert alert-warn" role="alert">
        <div>
          <p><strong>You are not the owner of any project.</strong> Commitments can only be created by a project owner, and the contract checks this again on-chain.</p>
          <p>As a contributor you can still <Link href="/commitments?status=ACTIVE">submit migrations to active commitments</Link>.</p>
        </div>
      </div>
    );
  }

  const fieldErr = (k: string) => (errors[k] ? <span className="error" id={`${k}-err`}>{errors[k]}</span> : null);
  const aria = (k: string) => ({ "aria-invalid": !!errors[k] || undefined, "aria-describedby": errors[k] ? `${k}-err` : undefined });

  return (
    <div className="layout-aside">
      <div className="card">
        <ol className="stepper" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>
              <span>Step {i + 1}</span>{s}
            </li>
          ))}
        </ol>

        {step === 0 ? (
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label" style={{ fontWeight: 600, marginBottom: "0.6rem" }}>Which project is funding this commitment?</legend>
            <div className="choice-grid">
              {projects.filter((p) => p.kind === "APPLICATION").map((p) => (
                <label key={p.slug} className="choice" style={!ownedSlugs.has(p.slug) ? { opacity: 0.6, cursor: "not-allowed" } : undefined}>
                  <input type="radio" name="project" value={p.slug} disabled={!ownedSlugs.has(p.slug)} checked={form.projectSlug === p.slug} onChange={() => set("projectSlug", p.slug)} />
                  <div>
                    <strong>{p.label}: {p.name}</strong>
                    <span>Depends on {p.dependencies.map((d) => d.label).join(", ") || "nothing"}. {ownedSlugs.has(p.slug) ? "You own this project." : "You are not an owner."}</span>
                  </div>
                </label>
              ))}
            </div>
            {fieldErr("projectSlug")}
          </fieldset>
        ) : null}

        {step === 1 ? (
          <div>
            <fieldset style={{ border: 0, padding: 0, margin: "0 0 1rem" }}>
              <legend style={{ fontWeight: 600, marginBottom: "0.6rem" }}>WHEN should this commitment become active?</legend>
              <div className="choice-grid">
                {(Object.keys(TRIGGER_LABELS) as TriggerType[]).map((t) => (
                  <label key={t} className="choice">
                    <input type="radio" name="trigger" value={t} checked={form.triggerType === t} onChange={() => set("triggerType", t)} />
                    <div><strong>{TRIGGER_LABELS[t]}</strong><span>{TRIGGER_HELP[t]}</span></div>
                  </label>
                ))}
              </div>
            </fieldset>
            {form.triggerType !== "COMMITMENT_EXECUTED" ? (
              <div className="field">
                <label htmlFor="source">Dependency that emits the event</label>
                <select id="source" value={form.sourceProjectSlug} onChange={(e) => set("sourceProjectSlug", e.target.value)} {...aria("sourceProjectSlug")}>
                  <option value="">Choose a dependency</option>
                  {project?.dependencies.map((d) => <option key={d.slug} value={d.slug}>{d.label} ({d.versionRange})</option>)}
                </select>
                <span className="hint">Only real dependencies of {project?.label} are listed. Events are submitted on-chain by the registered event adapter.</span>
                {fieldErr("sourceProjectSlug")}
              </div>
            ) : (
              <div className="field">
                <label htmlFor="parent">Commitment whose execution triggers this one</label>
                <select id="parent" value={form.parentCommitmentId} onChange={(e) => set("parentCommitmentId", e.target.value)} {...aria("parentCommitmentId")}>
                  <option value="">Choose an open commitment from another project</option>
                  {parentOptions.map((c) => <option key={c.id} value={c.id}>#{c.onchainId} {c.project.label}: {c.title} ({c.displayStatus.toLowerCase()})</option>)}
                </select>
                <span className="hint">Only existing commitments can be referenced, so circular dependencies are impossible. The contract enforces this too.</span>
                {fieldErr("parentCommitmentId")}
              </div>
            )}
          </div>
        ) : null}

        {step === 2 ? (
          <div>
            <div className="field">
              <label htmlFor="maintainer">IF approved by this maintainer</label>
              <select id="maintainer" value={form.maintainerAddress} onChange={(e) => set("maintainerAddress", e.target.value)} {...aria("maintainerAddress")}>
                <option value="">Choose a maintainer of {project?.label}</option>
                {maintainers.map((m) => <option key={m.address!} value={m.address!}>{m.name} ({shortAddress(m.address)})</option>)}
              </select>
              <span className="hint">Only this address can approve on-chain. A maintainer of another project cannot.</span>
              {fieldErr("maintainerAddress")}
            </div>
            <div className="field">
              <label htmlFor="condition">Required condition</label>
              <textarea id="condition" value={form.conditionText} onChange={(e) => set("conditionText", e.target.value)} maxLength={500} {...aria("conditionText")} />
              <span className="hint">Plain text for people. The contract does not judge code quality: the maintainer&apos;s approval is the verification.</span>
              {fieldErr("conditionText")}
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="amount">Reward held in escrow ({TOKEN_SYMBOL})</label>
                <input id="amount" type="text" inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} {...aria("amount")} />
                <span className="hint">Valueless test token. Locked in the contract until paid or refunded.</span>
                {fieldErr("amount")}
              </div>
              <div className="field">
                <label htmlFor="deadline">Deadline</label>
                <input id="deadline" type="datetime-local" value={form.deadline} onChange={(e) => set("deadline", e.target.value)} {...aria("deadline")} />
                <span className="hint">After this, execution is impossible and the funder can reclaim the escrow.</span>
                {fieldErr("deadline")}
              </div>
            </div>
            <div className="field">
              <label htmlFor="title">Title</label>
              <input id="title" type="text" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={120} {...aria("title")} />
              {fieldErr("title")}
            </div>
            <div className="field">
              <label htmlFor="action">THEN: action</label>
              <textarea id="action" value={form.actionText} onChange={(e) => set("actionText", e.target.value)} maxLength={500} {...aria("actionText")} />
              {fieldErr("actionText")}
            </div>
            <div className="field">
              <label htmlFor="recipient">Recipient rule</label>
              <input id="recipient" type="text" value={form.recipientRule} onChange={(e) => set("recipientRule", e.target.value)} maxLength={300} {...aria("recipientRule")} />
              <span className="hint">The payee is fixed on-chain at approval time to the approved contributor&apos;s address.</span>
              {fieldErr("recipientRule")}
            </div>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="stack">
            <h2 style={{ fontSize: "1.25rem" }}>Review before signing</h2>
            <div className="wit">
              <div className="wit-row when"><span className="wit-key">WHEN</span><span>{form.triggerType === "COMMITMENT_EXECUTED" ? `Commitment #${parentOptions.find((c) => c.id === form.parentCommitmentId)?.onchainId} is executed` : `${projects.find((p) => p.slug === form.sourceProjectSlug)?.label} publishes a ${TRIGGER_LABELS[form.triggerType].toLowerCase()}`}</span></div>
              <div className="wit-row if"><span className="wit-key">IF</span><span>{form.conditionText}</span></div>
              <div className="wit-row then"><span className="wit-key">THEN</span><span>{form.actionText} Reward: <strong>{form.amount} {TOKEN_SYMBOL}</strong>.</span></div>
            </div>
            <dl className="kv">
              <dt>Funding project</dt><dd>{project?.label}: {project?.name}</dd>
              <dt>Approving maintainer</dt><dd className="mono">{form.maintainerAddress}</dd>
              <dt>Deadline</dt><dd>{formatDateTime(form.deadline)}</dd>
              <dt>Escrow amount</dt><dd>{form.amount} {TOKEN_SYMBOL} (test token, no monetary value)</dd>
              <dt>Escrow held by</dt><dd className="mono">{config?.contracts?.registry}</dd>
              <dt>Network</dt><dd>{config?.networkName}</dd>
              <dt>Transactions</dt><dd>3: create, token allowance, deposit. Each pays a small gas fee in {config?.isLocalChain ? "local test ETH" : "testnet ETH"}{user.isDemo ? ", signed by the local demo identity" : ", confirmed in your wallet"}.</dd>
            </dl>
            {progress ? (
              <ol className="demo-steps" aria-live="polite">
                {progress.map((p, i) => (
                  <li key={i} className="demo-step" data-state={p.state === "done" ? "done" : p.state === "doing" ? "current" : "todo"}>
                    <span className="n">{p.state === "doing" ? <Spinner /> : i + 1}</span>
                    <div><h3>{p.label}</h3>{p.hash ? <p className="mono">{p.hash}</p> : p.state === "error" ? <p style={{ color: "var(--danger)" }}>Failed</p> : null}</div>
                    <span>{p.state === "done" ? <StatusBadge status="CONFIRMED" /> : null}</span>
                  </li>
                ))}
              </ol>
            ) : null}
            {failure ? <div className="alert alert-error" role="alert">{failure}</div> : null}
          </div>
        ) : null}

        <hr className="divider" />
        <div className="row">
          {step > 0 ? <button className="btn btn-secondary" onClick={() => setStep((s) => s - 1)} disabled={busy}>Back</button> : null}
          <span className="spacer" />
          {step < 4 ? <button className="btn btn-primary" onClick={next}>Continue</button> : (
            <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? <><Spinner /> Working…</> : "Create and fund on-chain"}</button>
          )}
        </div>
      </div>
      <aside className="card tint-ivory">
        <h2 style={{ fontSize: "1.15rem" }}>How this works</h2>
        <p className="small">A commitment is a rule recorded in a smart contract: <strong>when</strong> an event happens, <strong>if</strong> a named maintainer approves a contributor&apos;s work, <strong>then</strong> the escrow pays that contributor.</p>
        <p className="small">The reward is deposited now and stays in the contract. Nobody, including the operators of this site, can move it except by these rules.</p>
        <p className="small muted" style={{ margin: 0 }}>Every value is checked here, again by the server, and again by the contract.</p>
      </aside>
    </div>
  );
}
