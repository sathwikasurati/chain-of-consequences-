import type { Metadata } from "next";
import { DemoView } from "./DemoView";

export const metadata: Metadata = { title: "Guided demo" };

export default function Page() {
  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Demo Mode · Local chain</div>
          <h1>Guided demonstration</h1>
          <p>The complete Library A, Project B and Project C scenario. Every step sends real transactions to the local blockchain using clearly labelled demo identities. Only the upstream release and the pull request reference are simulated.</p>
        </div>
      </div>
      <DemoView />
    </div>
  );
}
