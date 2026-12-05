"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useApi } from "@/lib/client/useApi";
import { StatusBadge, ErrorNote, Skeleton, EmptyState } from "@/components/ui";
import { ShowcaseNotice } from "@/components/ShowcaseNotice";
import { DISPLAY_STATUSES, STATUS_LABELS, type DisplayStatus } from "@/lib/shared/domain";
import { formatDate, formatTokens } from "@/lib/shared/format";
import type { CommitmentView } from "@/lib/client/types";

const FILTERS: ("ALL" | DisplayStatus)[] = ["ALL", ...DISPLAY_STATUSES];

export function CommitmentsView() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = (params.get("status") ?? "ALL").toUpperCase();
  const [status, setStatus] = useState<"ALL" | DisplayStatus>(FILTERS.includes(initial as DisplayStatus) ? (initial as DisplayStatus) : "ALL");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [debounced, setDebounced] = useState(q);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const sp = new URLSearchParams();
    if (status !== "ALL") sp.set("status", status);
    if (debounced) sp.set("q", debounced);
    router.replace(`/commitments${sp.size ? `?${sp}` : ""}`, { scroll: false });
  }, [status, debounced, router]);

  const qs = new URLSearchParams({ status, ...(debounced ? { q: debounced } : {}) });
  const { data, error, loading, reload } = useApi<{ commitments: CommitmentView[] }>(`/api/commitments?${qs}`, { refreshMs: 8000 });

  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <h1>Commitments</h1>
          <p>Every conditional commitment recorded on the current contract deployment. Statuses are read from the chain.</p>
        </div>
        <Link className="btn btn-primary" href="/commitments/new">Create commitment</Link>
      </div>
      <ShowcaseNotice />
      <div className="filter-bar" role="search">
        <label className="sr-only" htmlFor="commit-search">Search commitments</label>
        <input id="commit-search" type="search" placeholder="Search by title, project or #ID" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} />
        <div className="seg" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button key={f} aria-pressed={status === f} onClick={() => setStatus(f)}>{f === "ALL" ? "All" : STATUS_LABELS[f]}</button>
          ))}
        </div>
      </div>
      {error ? <ErrorNote error={error} onRetry={() => reload()} /> : null}
      {loading && !data ? <div className="card"><Skeleton lines={5} /></div> : null}
      {data && data.commitments.length === 0 ? (
        <EmptyState title={debounced || status !== "ALL" ? "No commitments match these filters" : "No commitments yet"}
          action={<Link className="btn btn-primary" href="/commitments/new">Create the first commitment</Link>}>
          {debounced || status !== "ALL" ? "Try a different search or status." : "A project owner can create one in a few guided steps."}
        </EmptyState>
      ) : null}
      {data && data.commitments.length > 0 ? (
        <div className="table-wrap">
          <table className="data responsive">
            <caption className="sr-only">Commitments</caption>
            <thead>
              <tr>
                <th scope="col">ID</th><th scope="col">Funding project</th><th scope="col">Trigger</th><th scope="col">Required condition</th>
                <th scope="col">Action</th><th scope="col">Escrow</th><th scope="col">Deadline</th><th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.commitments.map((c) => (
                <tr key={c.id}>
                  <td data-label="ID"><Link className="row-link" href={`/commitments/${c.id}`}>#{c.onchainId}</Link></td>
                  <td data-label="Funding project"><Link className="row-link" href={`/commitments/${c.id}`}>{c.project.label}</Link><div className="small muted">{c.title}</div></td>
                  <td data-label="Trigger">{c.triggerLabel}<div className="small muted">{c.source ? `from ${c.source.label}` : c.parent ? `after #${c.parent.onchainId}` : ""}</div></td>
                  <td data-label="Required condition" className="small">{c.conditionText}</td>
                  <td data-label="Action" className="small">{c.actionText}</td>
                  <td data-label="Escrow" style={{ whiteSpace: "nowrap" }}>{formatTokens(c.amount)}</td>
                  <td data-label="Deadline" style={{ whiteSpace: "nowrap" }}>{formatDate(c.deadline)}</td>
                  <td data-label="Status"><StatusBadge status={c.displayStatus} />{c.pendingSubmissions ? <div className="small muted">{c.pendingSubmissions} to review</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
