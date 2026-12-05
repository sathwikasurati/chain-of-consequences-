import Link from "next/link";
import { HeroIllustration } from "@/components/HeroIllustration";
import { ChocolateChain } from "@/components/learn/ChocolateChain";
import { ShowcaseNotice } from "@/components/ShowcaseNotice";

export default function Landing() {
  return (
    <>
      <section className="hero">
        <div className="container">
          <ShowcaseNotice compact />
        </div>
        <div className="container hero-grid">
          <div>
            <div className="eyebrow">Open-source coordination protocol</div>
            <h1>When one project changes, the ecosystem responds.</h1>
            <p className="lede">Chain of Consequences connects open-source software events with verifiable commitments, escrow-backed rewards and coordinated responses.</p>
            <div className="row" style={{ marginTop: "1.5rem" }}>
              <Link className="btn btn-primary" href="/demo">Explore Demo</Link>
              <Link className="btn btn-secondary" href="/overview">Open Dashboard</Link>
            </div>
            <p className="small muted" style={{ marginTop: "1rem" }}>Hackathon prototype for PS-BLK-01. Runs on a local or test network with valueless test tokens.</p>
          </div>
          <HeroIllustration />
        </div>
      </section>

      <section className="section">
        <div className="container grid-2">
          <div>
            <div className="eyebrow">The coordination problem</div>
            <h2>Code is shared. Responses are not.</h2>
            <p>Hundreds of applications can depend on one authentication library. When that library ships a critical fix, a breaking release, or loses its maintainer, every downstream team reacts on its own: separate issue trackers, separate budgets, separate deadlines.</p>
            <p>Security scanners tell each team that something is wrong. They do not give teams a shared, enforceable way to say &ldquo;we will pay for this migration, and once it is done, the next project moves too&rdquo;.</p>
          </div>
          <div>
            <div className="eyebrow">Our approach</div>
            <h2>Conditional commitments, enforced by a contract</h2>
            <p>A project writes down, in advance, what it will do when an upstream event happens and locks the reward in a smart contract. The contract releases funds only when the agreed conditions are met, and a completed commitment can be the trigger for another project&apos;s commitment.</p>
            <p className="muted">People still judge the work: a named maintainer reviews each migration. The contract enforces who may approve, who gets paid, and when.</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div className="eyebrow">How a commitment reads</div>
            <h2>WHEN, IF, THEN</h2>
          </div>
          <div className="grid-3">
            <div className="card tint-blue"><h3>WHEN</h3><p className="small">An upstream event occurs: a critical release, a security advisory, a breaking release, or another commitment being executed. Only a registered event adapter can report it, and each event is accepted once.</p></div>
            <div className="card tint-ivory"><h3>IF</h3><p className="small">A contributor submits the migration and the maintainer named in the commitment approves that specific contributor before the deadline.</p></div>
            <div className="card tint-sage"><h3>THEN</h3><p className="small">The contract pays the escrowed reward to exactly that contributor, once, and activates any funded commitments that were waiting for this one.</p></div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container grid-2">
          <div>
            <div className="eyebrow">Escrow-backed execution</div>
            <h2>The money is locked before the work begins</h2>
            <div className="numbered">
              <div><strong>Deposit.</strong> The funding project deposits test tokens into the CommitmentRegistry contract. No administrator function can withdraw them.</div>
              <div><strong>Bind.</strong> The maintainer&apos;s approval records the contributor&apos;s address on-chain. Execution cannot pay anyone else.</div>
              <div><strong>Settle.</strong> Execution pays once. After the deadline, unexecuted escrow can only go back to the funder.</div>
            </div>
          </div>
          <div>
            <div className="eyebrow">Cross-project chain reactions</div>
            <h2>One execution can start the next</h2>
            <p>Project C can promise its own bounty that starts only when Project B&apos;s migration is paid. Each project funds its own escrow, so nothing is reused or created out of thin air.</p>
            <p>Dependencies may only point to earlier commitments, so circular chains are impossible, and each commitment can have at most five dependents, which keeps execution cost bounded.</p>
            <Link href="/ecosystem">See the live ecosystem graph</Link>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="learn-title">
        <div className="container">
          <div className="section-head">
            <div className="eyebrow">Learn by Playing</div>
            <h2 id="learn-title">Understand how one action can start a chain of consequences.</h2>
            <p className="muted">A one-minute story with chocolates and a locked reward box. No wallet, no sign-in, nothing stored.</p>
            <a className="btn btn-gold btn-sm" href="#chocolate-chain">Try the Mini Demo</a>
          </div>
          <div id="chocolate-chain"><ChocolateChain /></div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>See it run on a real contract</h2>
              <p className="muted" style={{ margin: 0 }}>The guided demo sends every step as a real transaction to the local blockchain.</p>
            </div>
            <div className="row">
              <Link className="btn btn-primary" href="/demo">Start the guided demo</Link>
              <Link className="btn btn-secondary" href="/overview">Open Dashboard</Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
