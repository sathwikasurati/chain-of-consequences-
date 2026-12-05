import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms & Conditions" };

export default function Page() {
  return (
    <div className="container page prose">
      <h1>Terms &amp; Conditions</h1>
      <p className="muted">These terms describe how this hackathon prototype may be used.</p>
      <h2>Test networks only</h2>
      <p>Chain of Consequences is a student prototype. It runs on a local development blockchain or a public test network. The tCOC token is a test asset with no monetary value. Do not send real cryptocurrency or mainnet assets to any address shown here.</p>
      <h2>No warranty</h2>
      <p>The software is provided as is, without warranty of any kind. The smart contracts have been tested by the team but have not been audited by an independent security firm.</p>
      <h2>What the contract does and does not check</h2>
      <p>The contract enforces who may report events, who may approve, who is paid, deadlines and single payment. It does not assess code quality. The named maintainer of each commitment is responsible for reviewing migrations, and the registered event adapter is trusted to report real upstream events.</p>
      <h2>Demo identities and simulated events</h2>
      <p>Demo identities are fictional, exist only on the local chain, and are clearly labelled. Repository releases and pull request references marked as simulated are not real events.</p>
      <h2>Acceptable use</h2>
      <p>Do not attempt to attack systems you are not authorised to test, and do not submit unlawful or personal content. Text you enter may be recorded on a public blockchain permanently.</p>
    </div>
  );
}
