import type { Metadata } from "next";
import { CreateWizard } from "./CreateWizard";

export const metadata: Metadata = { title: "Create commitment" };

export default function Page() {
  return (
    <div className="container page">
      <div className="page-head">
        <div>
          <h1>Create a commitment</h1>
          <p>Five short steps. Nothing is sent to the blockchain until you review and confirm.</p>
        </div>
      </div>
      <CreateWizard />
    </div>
  );
}
