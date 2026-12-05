import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/lib/server/session";
import { pendingReviewsFor } from "@/lib/server/queries";
import { syncChain } from "@/lib/server/indexer";
import { formatDateTime, formatTokens, shortAddress } from "@/lib/shared/format";
import { SignInPrompt } from "./SignInPrompt";

export const metadata: Metadata = { title: "Pending approvals" };

/** Server-protected page: authorisation is checked here on the server, not by hiding links. */
export default async function Page() {
  const session = await getSession();
  if (!session) {
    return (
      <div className="container page">
        <h1>Pending approvals</h1>
        <SignInPrompt />
      </div>
    );
  }
  const maintains = session.user.memberships.filter((m) => m.role === "MAINTAINER");
  if (maintains.length === 0) {
    return (
      <div className="container page">
        <h1>Pending approvals</h1>
        <div className="alert alert-error" role="alert">
          <p><strong>Access denied (403).</strong> This page is only available to project maintainers. Your account is not a maintainer of any project.</p>
        </div>
      </div>
    );
  }
  await syncChain();
  const reviews = await pendingReviewsFor(session.user);
  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <h1>Pending approvals</h1>
          <p>Submissions awaiting your review for commitments where you are the named maintainer ({maintains.map((m) => m.label).join(", ")}). You cannot approve other projects&apos; commitments.</p>
        </div>
      </div>
      {reviews.length === 0 ? (
        <div className="empty"><h3>Nothing to review</h3><p>New migration submissions for your commitments will appear here.</p></div>
      ) : (
        <div className="table-wrap">
          <table className="data responsive">
            <caption className="sr-only">Submissions awaiting review</caption>
            <thead><tr><th>Commitment</th><th>Contributor</th><th>Pull request</th><th>Submitted</th><th>Reward</th><th></th></tr></thead>
            <tbody>
              {reviews.map((r) => (
                <tr key={r.id}>
                  <td data-label="Commitment">#{r.commitment.onchainId} {r.commitment.project}<div className="small muted">{r.commitment.title}</div></td>
                  <td data-label="Contributor">{r.contributorName ?? "Contributor"}<div className="small mono">{shortAddress(r.contributorAddress)}</div></td>
                  <td data-label="Pull request" className="small">{r.prIsSimulated ? <><span className="tag tag-sim">Simulated</span> {r.prReference}</> : r.prReference}</td>
                  <td data-label="Submitted">{formatDateTime(r.createdAt)}</td>
                  <td data-label="Reward">{formatTokens(r.commitment.amount)}</td>
                  <td><Link className="btn btn-primary btn-sm" href={`/commitments/${r.commitment.id}`}>Review</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
