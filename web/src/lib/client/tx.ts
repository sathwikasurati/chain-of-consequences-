"use client";
import { api, announceChange } from "./api";
import { sendTransaction, ensureChain } from "./wallet";
import type { PublicConfig, SessionUser } from "./session";

export type TxResult = { hash: string; status: "PENDING" | "CONFIRMED" | "FAILED" | "REPLACED"; blockNumber: string | null; explorerUrl: string | null };
type Prepared =
  | { mode: "demo"; summary: string; tx: TxResult }
  | { mode: "wallet"; summary: string; commitmentId: string | null; request: { to: string; data: string; chainId: number } };

export type ActionBody =
  | { action: "approveToken" | "createCommitment" | "fundCommitment" | "execute" | "activateDependent" | "refund"; commitmentId: string }
  | { action: "approveSubmission"; submissionId: string };

/**
 * Runs one contract action end to end. The server authorises and simulates first;
 * success is only reported once the receipt is confirmed on-chain.
 */
export async function runAction(body: ActionBody, user: SessionUser, config: PublicConfig, onStatus?: (s: string) => void): Promise<TxResult> {
  onStatus?.("Checking permissions and simulating the transaction…");
  const prepared = await api<Prepared>("/api/tx/prepare", { body });
  let result: TxResult;
  if (prepared.mode === "demo") {
    result = prepared.tx;
  } else {
    await ensureChain(config);
    onStatus?.("Confirm the transaction in your wallet…");
    const hash = await sendTransaction(user.address, prepared.request);
    onStatus?.("Waiting for blockchain confirmation…");
    const r = await api<{ tx: TxResult }>("/api/tx/track", {
      body: { hash, action: body.action, commitmentId: prepared.commitmentId },
    });
    result = r.tx;
  }
  announceChange();
  if (result.status === "FAILED") throw new Error("The transaction was mined but reverted. No state changed.");
  if (result.status === "REPLACED") throw new Error("The transaction was replaced in the wallet before it was mined.");
  if (result.status === "PENDING") throw new Error("Still waiting for confirmation. The page will update once it is mined.");
  return result;
}
