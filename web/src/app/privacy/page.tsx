import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Page() {
  return (
    <div className="container page prose">
      <h1>Privacy Policy</h1>
      <p className="muted">Applies to this hackathon prototype. Last reviewed for the current build.</p>
      <div className="alert alert-warn"><p>A contact address for privacy requests has not been published yet. The team must add one before any public deployment.</p></div>
      <h2>What we store</h2>
      <ul>
        <li><strong>Wallet address</strong> of anyone who signs in with Sign-In with Ethereum. We never receive private keys.</li>
        <li><strong>Session records</strong>: a SHA-256 hash of your session token, a CSRF token, creation and expiry times. Sessions expire after a few hours.</li>
        <li><strong>Sign-in nonces</strong>: single-use random values that expire after five minutes.</li>
        <li><strong>Submissions</strong> you make: the pull request reference and the description you type, plus review outcomes.</li>
        <li><strong>Commitment details</strong> written by project owners, and records of transactions sent through this application.</li>
        <li><strong>Rate-limit counters</strong> keyed by network address or account for one-minute windows, deleted after about an hour.</li>
      </ul>
      <p>We do not collect names, email addresses, phone numbers or passwords. Display names shown in the demo belong to fictional demo identities.</p>
      <h2>Public blockchain data</h2>
      <p>Commitments, approvals, payments and wallet addresses recorded by the smart contract are public on the network they are sent to and cannot be deleted by us or anyone else. Do not put personal information in commitment or submission text.</p>
      <h2>Cookies and browser storage</h2>
      <p>One strictly necessary, HttpOnly session cookie keeps you signed in. The site stores one value in your browser&apos;s local storage to remember that you dismissed the getting-started guide. The Learn by Playing game keeps its state only in memory. There are no analytics, advertising or third-party trackers.</p>
      <h2>Who can see what</h2>
      <p>Submission descriptions and rejection reasons are visible only to the contributor, the funding project&apos;s team and administrators. Everything recorded on-chain is public.</p>
      <h2>Retention and deletion</h2>
      <p>Off-chain records are kept for the duration of the hackathon prototype. Local demo data can be reset at any time. On-chain records cannot be removed.</p>
    </div>
  );
}
