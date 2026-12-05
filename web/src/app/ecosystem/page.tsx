import type { Metadata } from "next";
import { EcosystemView } from "./EcosystemView";

export const metadata: Metadata = { title: "Ecosystem" };

export default function Page() {
  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <h1>Ecosystem</h1>
          <p>How the three projects depend on each other, which commitments are watching which events, and how one execution activates the next. Select a project for details.</p>
        </div>
      </div>
      <EcosystemView />
    </div>
  );
}
