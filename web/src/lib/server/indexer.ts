import "server-only";
import { getAddress } from "viem";
import { registryAbi } from "@/lib/chain/abi";
import { ONCHAIN_STATUS_FROM_INDEX, ONCHAIN_TO_TRIGGER } from "@/lib/shared/domain";
import { prisma } from "./db";
import { getDeployment, publicClient } from "./chain";

const CHUNK = 2_000n;
const MIN_INTERVAL_MS = 1_000;

type SyncResult = { ok: true; block: bigint } | { ok: false; reason: "no-deployment" | "chain-unavailable" | "chain-reset" };

let running: Promise<SyncResult> | null = null;
let lastRun = 0;
let lastResult: SyncResult | null = null;
let adaptiveChunk: bigint | null = null;

/**
 * Pulls CommitmentRegistry events into PostgreSQL and refreshes the mirrored state of
 * every touched commitment from the contract itself. Idempotent: logs are keyed by
 * (chainId, txHash, logIndex) and statuses are always re-read from the chain.
 */
export async function syncChain(force = false): Promise<SyncResult> {
  if (running) return running;
  if (!force && lastResult && Date.now() - lastRun < MIN_INTERVAL_MS) return lastResult;
  running = doSync()
    .catch((e): SyncResult => {
      console.error(`[indexer] sync failed: ${String(e?.shortMessage ?? e?.message ?? e).split("\n")[0]}`);
      return { ok: false, reason: "chain-unavailable" };
    })
    .finally(() => {
      running = null;
      lastRun = Date.now();
    });
  lastResult = await running;
  return lastResult;
}

const toJson = (v: unknown): unknown =>
  typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(toJson) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJson(x)])) : v;

async function doSync(): Promise<SyncResult> {
  const d = getDeployment();
  if (!d) return { ok: false, reason: "no-deployment" };
  const client = publicClient();
  const stateId = `${d.chainId}:${d.registry.toLowerCase()}`;
  // cacheTime 0: viem otherwise caches the height for ~4s, which after an evm_revert
  // would mark not-yet-mined blocks as indexed and silently skip their events.
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const state =
    (await prisma.syncState.findUnique({ where: { id: stateId } })) ??
    (await prisma.syncState.create({ data: { id: stateId, lastBlock: BigInt(d.deployBlock) - 1n } }));
  if (latest < state.lastBlock) {
    console.warn(`[indexer] chain height ${latest} is below the indexed block ${state.lastBlock}; the local chain was reset. Use Reset demo or restart the stack.`);
    return { ok: false, reason: "chain-reset" };
  }

  const touched = new Set<number>();
  const blockTimes = new Map<bigint, Date>();
  let chunk = adaptiveChunk ?? BigInt(process.env.INDEXER_BLOCK_CHUNK || String(CHUNK));
  if (chunk < 10n) chunk = 10n;
  const budgetUntil = Date.now() + 8_000;
  let from = state.lastBlock + 1n;
  while (from <= latest && Date.now() < budgetUntil) {
    const to = from + chunk - 1n > latest ? latest : from + chunk - 1n;
    let logs;
    try {
      logs = await client.getContractEvents({ address: d.registry, abi: registryAbi, fromBlock: from, toBlock: to });
    } catch (e) {
      if (chunk > 10n) {
        chunk = chunk > 100n ? 100n : 10n;
        adaptiveChunk = chunk;
        continue;
      }
      throw e;
    }
    for (const log of logs) {
      if (log.blockNumber === null || log.transactionHash === null || log.logIndex === null) continue;
      let ts = blockTimes.get(log.blockNumber);
      if (!ts) {
        const block = await client.getBlock({ blockNumber: log.blockNumber });
        ts = new Date(Number(block.timestamp) * 1000);
        blockTimes.set(log.blockNumber, ts);
      }
      const args = (log.args ?? {}) as Record<string, unknown>;
      const id = typeof args.id === "bigint" ? Number(args.id) : null;
      if (id) touched.add(id);
      if (log.eventName === "DependentCommitmentActivated" && typeof args.parentId === "bigint") touched.add(Number(args.parentId));

      await prisma.chainEventLog.upsert({
        where: { chainId_txHash_logIndex: { chainId: d.chainId, txHash: log.transactionHash, logIndex: log.logIndex } },
        create: {
          chainId: d.chainId,
          contractAddress: d.registry,
          txHash: log.transactionHash,
          logIndex: log.logIndex,
          blockNumber: log.blockNumber,
          blockTimestamp: ts,
          eventName: log.eventName,
          onchainCommitmentId: id,
          args: toJson(args) as object,
        },
        update: {},
      });

      if (log.eventName === "CommitmentCreated" && id) await linkCreated(d.registry, d.chainId, id, args, ts);
      if (log.eventName === "Approved" && id) await markApproved(d.registry, id, args, ts);
    }
    // Compare-and-set: if the cursor moved underneath us (a demo reset, or a concurrent
    // sync in another module instance), stop instead of writing a stale block number.
    const moved = await prisma.syncState.updateMany({ where: { id: stateId, lastBlock: from - 1n }, data: { lastBlock: to } });
    if (moved.count !== 1) return { ok: false, reason: "chain-reset" };
    from = to + 1n;
  }

  for (const id of touched) await refreshCommitment(d.registry, id);
  return { ok: true, block: from > 0n ? from - 1n : latest };
}

/** Links an on-chain CommitmentCreated to the draft that carried the same metadata hash. */
async function linkCreated(registry: `0x${string}`, chainId: number, id: number, args: Record<string, unknown>, ts: Date) {
  const metadataHash = String(args.metadataHash).toLowerCase();
  const existing = await prisma.commitment.findUnique({ where: { metadataHash } });
  if (existing) {
    if (existing.onchainId === null) {
      await prisma.commitment.update({ where: { id: existing.id }, data: { onchainId: id, contractAddress: registry } });
    }
    return;
  }
  // Created directly against the contract, outside this application. Record it honestly.
  const project = await prisma.project.findUnique({ where: { onchainKey: String(args.projectKey).toLowerCase() } });
  if (!project) return;
  const funder = getAddress(String(args.funder));
  const user = await prisma.user.upsert({ where: { address: funder }, create: { address: funder }, update: {} });
  const trigger = ONCHAIN_TO_TRIGGER[Number(args.trigger)];
  if (!trigger) return;
  const source = trigger === "COMMITMENT_EXECUTED"
    ? null
    : await prisma.project.findUnique({ where: { onchainKey: String(args.sourceProject).toLowerCase() } });
  const parent = trigger === "COMMITMENT_EXECUTED"
    ? await prisma.commitment.findFirst({ where: { contractAddress: registry, onchainId: Number(args.parentId) } })
    : null;
  await prisma.commitment.create({
    data: {
      chainId, contractAddress: registry, onchainId: id, metadataHash,
      projectId: project.id, createdById: user.id,
      title: `Commitment #${id} (created outside this application)`,
      conditionText: "No off-chain description was provided.",
      actionText: "Pay the escrowed amount to the contributor approved by the named maintainer.",
      recipientRule: "Contributor approved on-chain by the maintainer.",
      triggerType: trigger, sourceProjectId: source?.id ?? null, parentId: parent?.id ?? null,
      amount: String(args.amount), deadline: new Date(Number(args.deadline) * 1000),
      maintainerAddress: getAddress(String(args.maintainer)), funderAddress: funder, createdAt: ts,
    },
  });
}

async function markApproved(registry: `0x${string}`, id: number, args: Record<string, unknown>, ts: Date) {
  const c = await prisma.commitment.findFirst({ where: { contractAddress: registry, onchainId: id } });
  if (!c) return;
  const hash = String(args.submissionHash).toLowerCase();
  const maintainer = await prisma.user.findUnique({ where: { address: getAddress(String(args.maintainer)) } });
  await prisma.submission.updateMany({
    where: { commitmentId: c.id, submissionHash: hash, status: { not: "APPROVED" } },
    data: { status: "APPROVED", reviewedAt: ts, reviewedById: maintainer?.id ?? null, rejectionReason: null },
  });
  await prisma.submission.updateMany({
    where: { commitmentId: c.id, status: "PENDING", submissionHash: { not: hash } },
    data: { status: "REJECTED", reviewedAt: ts, rejectionReason: "Another submission was approved for this commitment." },
  });
}

export async function refreshCommitment(registry: `0x${string}`, onchainId: number) {
  const c = await prisma.commitment.findFirst({ where: { contractAddress: registry, onchainId } });
  if (!c) return;
  const data = await publicClient().readContract({
    address: registry, abi: registryAbi, functionName: "getCommitment", args: [BigInt(onchainId)],
  });
  const status = ONCHAIN_STATUS_FROM_INDEX[Number(data.status)];
  const zero = /^0x0+$/;
  await prisma.commitment.update({
    where: { id: c.id },
    data: {
      status,
      contributorAddress: zero.test(data.contributor) ? null : getAddress(data.contributor),
      submissionHash: zero.test(data.submissionHash) ? null : data.submissionHash.toLowerCase(),
      activatedAt: data.activatedAt > 0n ? new Date(Number(data.activatedAt) * 1000) : null,
      syncedAt: new Date(),
    },
  });
}
