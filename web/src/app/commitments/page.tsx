import type { Metadata } from "next";
import { Suspense } from "react";
import { CommitmentsView } from "./CommitmentsView";

export const metadata: Metadata = { title: "Commitments" };

export default function Page() {
  return (
    <Suspense>
      <CommitmentsView />
    </Suspense>
  );
}
