import type { Metadata } from "next";

export const metadata: Metadata = { title: "About the team" };

const MEMBERS = ["Bhavishya", "Sathwika", "Deepthi", "Yasaswini"];

export default function Page() {
  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Team Latent Space</div>
          <h1>About the team</h1>
          <p>Chain of Consequences was built for problem statement PS-BLK-01 in the Blockchain and Web3 domain by four students of Amrita Vishwa Vidyapeetham, Coimbatore.</p>
        </div>
      </div>
      <div className="grid-2" style={{ maxWidth: 720 }}>
        {MEMBERS.map((m) => (
          <div key={m} className="card"><h2 style={{ fontSize: "1.25rem", margin: 0 }}>{m}</h2><p className="small muted" style={{ margin: 0 }}>Team Latent Space</p></div>
        ))}
      </div>
      <section className="card tint-ivory prose" style={{ marginTop: "1.5rem" }}>
        <h2 style={{ marginTop: 0 }}>What we set out to show</h2>
        <p className="small">That independent open-source projects can make conditional, enforceable commitments to each other: when an upstream event happens and the agreed conditions are satisfied, the agreed action executes, and that execution can trigger the next project&apos;s response.</p>
      </section>
    </div>
  );
}
