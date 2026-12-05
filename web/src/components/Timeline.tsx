"use client";
import Link from "next/link";
import { LayerTag, TxHash } from "./ui";
import { formatDateTime } from "@/lib/shared/format";

export type TimelineItem = {
  id: string; at: string; kind: string; layer: "onchain" | "offchain" | "simulated"; title: string; detail: string;
  commitmentId: string | null; onchainId: number | null; txHash: string | null; blockNumber: string | null; explorerUrl: string | null;
};

export function Timeline({ items, linkCommitments = true }: { items: TimelineItem[]; linkCommitments?: boolean }) {
  return (
    <ol className="timeline">
      {items.map((i) => (
        <li key={i.id} data-layer={i.layer}>
          <div className="t-title">{i.title}</div>
          {i.detail ? <div className="t-detail">{i.detail}</div> : null}
          <div className="t-meta">
            <LayerTag layer={i.layer} />
            <time dateTime={i.at}>{formatDateTime(i.at)}</time>
            {i.blockNumber ? <span>Block {i.blockNumber}</span> : null}
            {i.txHash ? <TxHash hash={i.txHash} explorerUrl={i.explorerUrl} /> : null}
            {linkCommitments && i.commitmentId ? <Link href={`/commitments/${i.commitmentId}`}>{i.onchainId ? `Commitment #${i.onchainId}` : "View commitment"}</Link> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
