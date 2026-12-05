import "server-only";
import { decodeFunctionData, encodeFunctionData, getAddress, type Abi, type Account, type Hash } from "viem";
import { registryAbi, tokenAbi } from "@/lib/chain/abi";
import { TRIGGER_TO_ONCHAIN, displayStatus } from "@/lib/shared/domain";
import type { ActionName, TxPrepareInput } from "@/lib/shared/schemas";
import { prisma } from "./db";
import { ApiError, badRequest, chainApiError, conflict, forbidden, notFound } from "./errors";
import { canReviewCommitment, hasProjectRole, sameAddress } from "./authz";
import { demoAccount, explorerTxUrl, publicClient, requireDeployment, walletFor, withSenderLock } from "./chain";
import { syncChain } from "./indexer";
import type { SessionUser } from "./session";
import { personaByAddress } from "./personas";

type PreparedCall = {
  action: ActionName;
  address: `0x${string}`;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
  commitmentId: string | null;
  summary: string;
};

async function loadCommitment(id: string) {
  const c = await prisma.commitment.findUnique({ where: { id }, include: { parent: true, project: true, sourceProject: true } });
  if (!c) throw notFound("Commitment");
  return c;
}

const requireOnchain = (c: { onchainId: number | null }) => {
  if (!c.onchainId) throw conflict("This commitment has not been confirmed on-chain yet.");
  return BigInt(c.onchainId);
};

/** Builds a contract call after enforcing off-chain authorisation. The contract re-checks everything. */
export async function buildCall(user: SessionUser, input: TxPrepareInput): Promise<PreparedCall> {
  const d = requireDeployment();
  await syncChain(true);
  switch (input.action) {
    case "createCommitment": {
      const c = await loadCommitment(input.commitmentId);
      if (c.onchainId) throw conflict("This commitment already exists on-chain.");
      if (c.createdById !== user.id) throw forbidden("Only the person who prepared this commitment can submit it.");
      if (!hasProjectRole(user, c.projectId, ["OWNER"])) throw forbidden("Only the project owner can create commitments for this project.");
      if (!sameAddress(c.funderAddress, user.address)) throw forbidden();
      let parentOnchain = 0n;
      if (c.triggerType === "COMMITMENT_EXECUTED") {
        if (!c.parent?.onchainId) throw conflict("The parent commitment is not on-chain.");
        parentOnchain = BigInt(c.parent.onchainId);
      }
      return {
        action: "createCommitment", address: d.registry, abi: registryAbi as Abi, functionName: "createCommitment",
        args: [
          c.project.onchainKey as `0x${string}`, getAddress(c.maintainerAddress), TRIGGER_TO_ONCHAIN[c.triggerType],
          (c.sourceProject?.onchainKey ?? `0x${"0".repeat(64)}`) as `0x${string}`, parentOnchain, BigInt(c.amount),
          BigInt(Math.floor(c.deadline.getTime() / 1000)), c.metadataHash as `0x${string}`,
        ],
        commitmentId: c.id,
        summary: `Create commitment "${c.title}"`,
      };
    }
    case "approveToken": {
      const c = await loadCommitment(input.commitmentId);
      if (!sameAddress(c.funderAddress, user.address)) throw forbidden("Only the funder can deposit escrow for this commitment.");
      return {
        action: "approveToken", address: d.token, abi: tokenAbi as Abi, functionName: "approve",
        args: [d.registry, BigInt(c.amount)], commitmentId: c.id,
        summary: "Allow the escrow contract to take exactly this commitment's amount",
      };
    }
    case "fundCommitment": {
      const c = await loadCommitment(input.commitmentId);
      if (!sameAddress(c.funderAddress, user.address)) throw forbidden("Only the funder can deposit escrow for this commitment.");
      if (!hasProjectRole(user, c.projectId, ["OWNER"])) throw forbidden("Only the project owner can fund this commitment.");
      return {
        action: "fundCommitment", address: d.registry, abi: registryAbi as Abi, functionName: "fundCommitment",
        args: [requireOnchain(c)], commitmentId: c.id, summary: "Deposit escrow",
      };
    }
    case "approveSubmission": {
      const s = await prisma.submission.findUnique({ where: { id: input.submissionId }, include: { commitment: true } });
      if (!s) throw notFound("Submission");
      if (!canReviewCommitment(user, s.commitment)) {
        throw forbidden("Only the maintainer named in this commitment can approve its submissions.");
      }
      if (s.status !== "PENDING") throw conflict("This submission has already been reviewed.");
      if (sameAddress(s.contributorAddress, user.address)) throw forbidden("You cannot approve your own submission.");
      return {
        action: "approveSubmission", address: d.registry, abi: registryAbi as Abi, functionName: "approve",
        args: [requireOnchain(s.commitment), getAddress(s.contributorAddress), s.submissionHash as `0x${string}`],
        commitmentId: s.commitmentId, summary: "Approve the migration and bind payment to this contributor",
      };
    }
    case "execute": {
      const c = await loadCommitment(input.commitmentId);
      return {
        action: "execute", address: d.registry, abi: registryAbi as Abi, functionName: "execute",
        args: [requireOnchain(c)], commitmentId: c.id, summary: "Execute the approved commitment and pay the contributor",
      };
    }
    case "activateDependent": {
      const c = await loadCommitment(input.commitmentId);
      if (c.triggerType !== "COMMITMENT_EXECUTED") throw badRequest("Only dependent commitments can be activated this way.");
      return {
        action: "activateDependent", address: d.registry, abi: registryAbi as Abi, functionName: "activateDependentCommitment",
        args: [requireOnchain(c)], commitmentId: c.id, summary: "Activate this dependent commitment",
      };
    }
    case "refund": {
      const c = await loadCommitment(input.commitmentId);
      if (!sameAddress(c.funderAddress, user.address)) throw forbidden("Only the funder can claim a refund.");
      if (displayStatus(c.status, c.deadline) !== "EXPIRED") throw conflict("A refund is only possible after the deadline has passed without execution.");
      return {
        action: "refund", address: d.registry, abi: registryAbi as Abi, functionName: "refund",
        args: [requireOnchain(c)], commitmentId: c.id, summary: "Return escrow to the funder",
      };
    }
  }
}

/** Simulates the call from the user's address so failures are explained before signing. */
export async function preflight(call: PreparedCall, from: `0x${string}`) {
  try {
    await publicClient().simulateContract({
      account: from, address: call.address, abi: call.abi, functionName: call.functionName, args: call.args as unknown[],
    });
  } catch (e) {
    throw chainApiError(e);
  }
}

export function encodeCall(call: PreparedCall) {
  return {
    to: call.address,
    data: encodeFunctionData({ abi: call.abi, functionName: call.functionName, args: call.args as unknown[] }),
    chainId: requireDeployment().chainId,
  };
}

export type TxOutcome = {
  hash: Hash;
  status: "PENDING" | "CONFIRMED" | "FAILED" | "REPLACED";
  blockNumber: string | null;
  explorerUrl: string | null;
  replacedBy?: string | null;
};

/** Waits for a receipt and records the outcome, handling replaced transactions. */
export async function trackTransaction(opts: {
  hash: Hash; action: ActionName | "submitEvent"; from: `0x${string}`; commitmentId: string | null; userId: string | null; viaDemoSigner: boolean; timeoutMs?: number;
}): Promise<TxOutcome> {
  const d = requireDeployment();
  const existing = await prisma.chainTransaction.findUnique({ where: { hash: opts.hash } });
  if (existing && existing.status !== "PENDING") {
    return { hash: opts.hash, status: existing.status, blockNumber: existing.blockNumber?.toString() ?? null, explorerUrl: explorerTxUrl(opts.hash), replacedBy: existing.replacedBy };
  }
  if (!existing) {
    await prisma.chainTransaction.create({
      data: {
        chainId: d.chainId, hash: opts.hash, action: opts.action, fromAddress: opts.from, commitmentId: opts.commitmentId,
        initiatedById: opts.userId, viaDemoSigner: opts.viaDemoSigner,
      },
    });
  }
  let replacedBy: Hash | null = null;
  try {
    const receipt = await publicClient().waitForTransactionReceipt({
      hash: opts.hash,
      timeout: opts.timeoutMs ?? 60_000,
      onReplaced: (r) => {
        if (r.reason !== "repriced") replacedBy = r.transaction.hash;
      },
    });
    if (replacedBy) {
      await prisma.chainTransaction.update({ where: { hash: opts.hash }, data: { status: "REPLACED", replacedBy } });
      await syncChain(true);
      return { hash: opts.hash, status: "REPLACED", blockNumber: receipt.blockNumber.toString(), explorerUrl: explorerTxUrl(opts.hash), replacedBy };
    }
    const status = receipt.status === "success" ? "CONFIRMED" : "FAILED";
    await prisma.chainTransaction.update({
      where: { hash: opts.hash },
      data: {
        status, blockNumber: receipt.blockNumber, blockHash: receipt.blockHash, gasUsed: receipt.gasUsed.toString(),
        errorMessage: status === "FAILED" ? "The transaction was mined but reverted." : null,
      },
    });
    await syncChain(true);
    return { hash: opts.hash, status, blockNumber: receipt.blockNumber.toString(), explorerUrl: explorerTxUrl(opts.hash) };
  } catch (e) {
    const name = (e as Error)?.name ?? "";
    if (/WaitForTransactionReceiptTimeoutError/.test(name)) {
      return { hash: opts.hash, status: "PENDING", blockNumber: null, explorerUrl: explorerTxUrl(opts.hash) };
    }
    if (/TransactionNotFoundError|TransactionReceiptNotFoundError/.test(name)) {
      await prisma.chainTransaction.update({ where: { hash: opts.hash }, data: { status: "FAILED", errorMessage: "Transaction not found on this chain." } });
      return { hash: opts.hash, status: "FAILED", blockNumber: null, explorerUrl: null };
    }
    throw chainApiError(e);
  }
}

/** Demo Mode: send the prepared call with the signed-in demo identity's local key. */
export async function sendAsDemo(user: SessionUser, call: PreparedCall): Promise<TxOutcome> {
  const persona = personaByAddress(user.address);
  if (!user.isDemo || !persona) throw forbidden("Server-side signing is only available for local demo identities.");
  const account: Account = demoAccount(persona.index);
  if (!sameAddress(account.address, user.address)) throw forbidden();
  await preflight(call, user.address);
  const wallet = walletFor(account);
  const hash = await withSenderLock(account.address, async () => {
    try {
      return await wallet.writeContract({
        address: call.address, abi: call.abi, functionName: call.functionName, args: call.args as unknown[], account, chain: wallet.chain,
      });
    } catch (e) {
      throw chainApiError(e);
    }
  });
  return trackTransaction({ hash, action: call.action, from: account.address, commitmentId: call.commitmentId, userId: user.id, viaDemoSigner: true });
}

/** Confirms that a wallet-submitted hash really is the caller's transaction to our contracts. */
/** Which contract function each action must call. */
const EXPECTED_CALL: Record<ActionName, { contract: "registry" | "token"; functionName: string }> = {
  createCommitment: { contract: "registry", functionName: "createCommitment" },
  approveToken: { contract: "token", functionName: "approve" },
  fundCommitment: { contract: "registry", functionName: "fundCommitment" },
  approveSubmission: { contract: "registry", functionName: "approve" },
  execute: { contract: "registry", functionName: "execute" },
  activateDependent: { contract: "registry", functionName: "activateDependentCommitment" },
  refund: { contract: "registry", functionName: "refund" },
};

/**
 * Verifies that a wallet-sent transaction is what the user claims: sent by their
 * signed-in address, to our contract, calling the function for this action, and
 * referring to this commitment. Prevents attaching unrelated transactions to a
 * commitment's history.
 */
export async function verifyWalletTx(
  hash: Hash,
  user: SessionUser,
  action: ActionName,
  commitment: { onchainId: number | null; metadataHash: string } | null,
) {
  const d = requireDeployment();
  let tx;
  for (let i = 0; i < 10; i++) {
    tx = await publicClient().getTransaction({ hash }).catch(() => null);
    if (tx) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!tx) throw new ApiError(404, "tx_not_found", "The transaction was not found on this chain.");
  if (!sameAddress(tx.from, user.address)) throw forbidden("This transaction was not sent by your signed-in wallet.");
  const expected = EXPECTED_CALL[action];
  const target = expected.contract === "registry" ? d.registry : d.token;
  if (!tx.to || !sameAddress(tx.to, target)) {
    throw badRequest("This transaction is not addressed to the expected Chain of Consequences contract.");
  }
  let call;
  try {
    call = decodeFunctionData({ abi: (expected.contract === "registry" ? registryAbi : tokenAbi) as Abi, data: tx.input });
  } catch {
    throw badRequest("This transaction does not call a Chain of Consequences function.");
  }
  if (call.functionName !== expected.functionName) throw badRequest("This transaction does not match the requested action.");
  const args = (call.args ?? []) as readonly unknown[];
  if (action === "approveToken") {
    if (!sameAddress(String(args[0]), d.registry)) throw badRequest("The token approval is not for the commitment registry.");
    return;
  }
  if (!commitment) throw badRequest("This action requires a commitment.");
  if (action === "createCommitment") {
    if (String(args[7]).toLowerCase() !== commitment.metadataHash.toLowerCase()) {
      throw badRequest("This transaction does not create this commitment.");
    }
    return;
  }
  if (commitment.onchainId === null || BigInt(String(args[0])) !== BigInt(commitment.onchainId)) {
    throw badRequest("This transaction refers to a different commitment.");
  }
}
