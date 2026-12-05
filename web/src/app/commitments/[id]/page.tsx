import type { Metadata } from "next";
import { CommitmentDetail } from "./CommitmentDetail";

export const metadata: Metadata = { title: "Commitment" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CommitmentDetail id={id} />;
}
