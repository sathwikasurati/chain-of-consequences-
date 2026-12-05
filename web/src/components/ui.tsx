"use client";
import { useState, type ReactNode } from "react";
import { STATUS_HELP, STATUS_LABELS, type DisplayStatus } from "@/lib/shared/domain";
import { shortAddress, shortHash } from "@/lib/shared/format";

export function StatusBadge({ status }: { status: DisplayStatus | string }) {
  const label = (STATUS_LABELS as Record<string, string>)[status] ?? status.charAt(0) + status.slice(1).toLowerCase();
  const help = (STATUS_HELP as Record<string, string>)[status];
  return <span className={`badge badge-${status}`} title={help}>{label}</span>;
}

export function TxHash({ hash, explorerUrl }: { hash: string; explorerUrl?: string | null }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="row" style={{ gap: "0.35rem", display: "inline-flex" }}>
      {explorerUrl ? (
        <a className="mono" href={explorerUrl} target="_blank" rel="noopener noreferrer" title={hash}>{shortHash(hash)}</a>
      ) : (
        <span className="mono" title={hash}>{shortHash(hash)}</span>
      )}
      <button
        type="button" className="btn btn-ghost btn-sm" style={{ minHeight: 24, padding: "0 0.35rem" }}
        onClick={() => navigator.clipboard?.writeText(hash).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
        aria-label={`Copy transaction hash ${hash}`}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

export function Address({ value, label }: { value: string | null | undefined; label?: string | null }) {
  if (!value) return <span className="muted">None</span>;
  return (
    <span title={value}>
      {label ? <>{label} </> : null}
      <span className="mono">{shortAddress(value)}</span>
    </span>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: { message: string } | string; onRetry?: () => void }) {
  return (
    <div className="alert alert-error" role="alert">
      <div>
        <p>{typeof error === "string" ? error : error.message}</p>
        {onRetry ? <button className="btn btn-secondary btn-sm" onClick={onRetry}>Try again</button> : null}
      </div>
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="stack" role="status" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => <div key={i} className="skeleton" style={{ height: 18, width: `${90 - i * 12}%` }} />)}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

export function LayerTag({ layer }: { layer: "onchain" | "offchain" | "simulated" }) {
  if (layer === "onchain") return <span className="tag tag-onchain">On-chain</span>;
  if (layer === "simulated") return <span className="tag tag-sim">Simulated event</span>;
  return <span className="tag tag-off">Off-chain record</span>;
}
