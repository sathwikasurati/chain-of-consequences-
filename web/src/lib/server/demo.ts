import "server-only";
import { parseEther, parseUnits } from "viem";
import { registryAbi, tokenAbi } from "@/lib/chain/abi";
import { displayStatus } from "@/lib/shared/domain";
import { prisma } from "./db";
import { env } from "./env";
import { ApiError, describeChainError } from "./errors";
import { deployerDevAccount, eventAdapterAccount, getDeployment, publicClient, requireDeployment, walletFor, withSenderLock } from "./chain";
import { personaByKey, demoPersonas } from "./personas";
import { syncChain } from "./indexer";
import { buildCall } from "./transactions";
import type { SessionUser } from "./session";

export function requireDemo() {
  if (!env().demoEnabled) throw new ApiError(404, "not_found", "Not found.");
}

/** The demo scenario's commitments, derived from real data (refresh-safe). */
export async function scenario() {
  await syncChain();
  const d = getDeployment();
  const where = { contractAddress: d?.registry ?? "none", onchainId: { not: null } };
  const b = await prisma.commitment.findFirst({
    where: { ...where, project: { slug: "project-b" }, triggerType: "CRITICAL_RELEASE", sourceProject: { slug: "library-a" } },
    orderBy: { onchainId: "desc" },
    include: { submissions: { orderBy: { createdAt: "desc" } } },
  });
  const c = b
    ? await prisma.commitment.findFirst({ where: { ...where, project: { slug: "project-c" }, parentId: b.id }, orderBy: { onchainId: "desc" } })
    : null;
  const event = await prisma.repoEvent.findFirst({
    where: { project: { slug: "library-a" }, eventKey: { not: "" } },
    orderBy: { createdAt: "desc" },
  });
  return { b, c, event, deployment: d };
}

export async function demoStatus() {
  const { b, c, event, deployment } = await scenario();
  const personas = demoPersonas();
  const balances: Record<string, string | null> = {};
  let escrow: { total: string; held: string } | null = null;
  if (deployment) {
    const client = publicClient();
    try {
      for (const key of ["b-owner", "c-owner", "contributor"]) {
        const p = personas.find((x) => x.key === key);
        if (p) balances[key] = (await client.readContract({ address: deployment.token, abi: tokenAbi, functionName: "balanceOf", args: [p.address] })).toString();
      }
      const [total, held] = await Promise.all([
        client.readContract({ address: deployment.registry, abi: registryAbi, functionName: "totalEscrowed" }),
        client.readContract({ address: deployment.token, abi: tokenAbi, functionName: "balanceOf", args: [deployment.registry] }),
      ]);
      escrow = { total: total.toString(), held: held.toString() };
    } catch {
      escrow = null;
    }
  }
  const brief = (x: typeof c) =>
    x ? { id: x.id, onchainId: x.onchainId, title: x.title, amount: x.amount, status: x.status, displayStatus: displayStatus(x.status, x.deadline), contributorAddress: x.contributorAddress } : null;
  const subs = b?.submissions ?? [];
  return {
    b: brief(b),
    c: brief(c),
    event: event ? { id: event.id, version: event.version, status: event.status, txHash: event.txHash, matched: event.matchedOnchainIds, source: event.source } : null,
    submissions: subs.map((s) => ({ id: s.id, status: s.status, contributorAddress: s.contributorAddress, prReference: s.prUrl })),
    balances,
    escrow,
    personas: personas.map((p) => ({ key: p.key, name: p.name, title: p.title, address: p.address })),
  };
}

type ProbeResult = { layer: string; outcome: "rejected" | "allowed"; message: string; revert?: string };

async function simulate(fn: () => Promise<unknown>): Promise<ProbeResult> {
  try {
    await fn();
    return { layer: "Smart contract (simulated call, no state change)", outcome: "allowed", message: "The contract would have accepted this call." };
  } catch (e) {
    const info = describeChainError(e);
    return { layer: "Smart contract (simulated call, no state change)", outcome: "rejected", message: info.message, revert: info.revertName };
  }
}

/** Demonstrates that invalid actions are rejected, without changing any state. */
export async function runProbe(probe: string): Promise<{ title: string; results: ProbeResult[] }> {
  const d = requireDeployment();
  const client = publicClient();
  const { b, event } = await scenario();
  const count = await client.readContract({ address: d.registry, abi: registryAbi, functionName: "commitmentCount" });

  if (probe === "unauthorisedApproval") {
    const intruder = personaByKey("c-maintainer");
    if (!intruder || !b) throw new ApiError(409, "not_ready", "Create Project B's commitment first.");
    const results: ProbeResult[] = [];
    const s = b.submissions.find((x) => x.status === "PENDING") ?? b.submissions[0];
    // Layer 1: the API authorisation the real UI uses.
    const user = await prisma.user.findUnique({ where: { address: intruder.address }, include: { memberships: { include: { project: true } } } });
    if (s && user) {
      const su: SessionUser = {
        id: user.id, address: user.address as `0x${string}`, displayName: user.displayName, isAdmin: user.isAdmin, isDemo: true,
        memberships: user.memberships.map((m) => ({ projectId: m.projectId, slug: m.project.slug, label: m.project.label, role: m.role })),
      };
      try {
        await buildCall(su, { action: "approveSubmission", submissionId: s.id });
        results.push({ layer: "Server authorisation", outcome: "allowed", message: "The API would have allowed this." });
      } catch (e) {
        results.push({ layer: "Server authorisation (HTTP 403)", outcome: "rejected", message: e instanceof ApiError ? e.message : "Rejected." });
      }
    }
    // Layer 2: the contract itself, even if the API were bypassed.
    results.push(await simulate(() => client.simulateContract({
      account: intruder.address, address: d.registry, abi: registryAbi, functionName: "approve",
      args: [BigInt(b.onchainId!), intruder.address === b.maintainerAddress ? d.deployer : (personaByKey("contributor")!.address), `0x${"11".repeat(32)}`],
    })));
    return { title: "Project C's maintainer tries to approve Project B's bounty", results };
  }
  if (probe === "replayEvent") {
    if (!event) throw new ApiError(409, "not_ready", "Publish Library A's release event first.");
    const lib = await prisma.project.findUniqueOrThrow({ where: { slug: "library-a" } });
    return {
      title: `The event adapter re-submits the already recorded ${event.version} release`,
      results: [await simulate(() => client.simulateContract({
        account: eventAdapterAccount(), address: d.registry, abi: registryAbi, functionName: "submitEvent",
        args: [event.eventKey as `0x${string}`, lib.onchainKey as `0x${string}`, 1, []],
      }))],
    };
  }
  if (probe === "fakeEventAdapter") {
    const fake = personaByKey("contributor")!;
    const lib = await prisma.project.findUniqueOrThrow({ where: { slug: "library-a" } });
    return {
      title: "A contributor's wallet pretends to be the event adapter",
      results: [await simulate(() => client.simulateContract({
        account: fake.address, address: d.registry, abi: registryAbi, functionName: "submitEvent",
        args: [`0x${"ab".repeat(32)}`, lib.onchainKey as `0x${string}`, 1, []],
      }))],
    };
  }
  if (probe === "duplicateExecution") {
    if (!b || count === 0n) throw new ApiError(409, "not_ready", "Create Project B's commitment first.");
    return {
      title: `Someone tries to execute commitment #${b.onchainId} ${b.status === "EXECUTED" ? "a second time" : "before approval"}`,
      results: [await simulate(() => client.simulateContract({
        account: personaByKey("contributor")!.address, address: d.registry, abi: registryAbi, functionName: "execute", args: [BigInt(b.onchainId!)],
      }))],
    };
  }
  throw new ApiError(400, "bad_request", "Unknown probe.");
}

/** Sends local test ETH and test tokens to a signed-in browser wallet (local chain only, once). */
export async function faucet(address: `0x${string}`) {
  const d = requireDeployment();
  const client = publicClient();
  const bal = await client.readContract({ address: d.token, abi: tokenAbi, functionName: "balanceOf", args: [address] });
  if (bal >= parseUnits("200", 18)) throw new ApiError(409, "already_funded", "This wallet already holds local test tokens.");
  const admin = deployerDevAccount();
  const wallet = walletFor(admin);
  const hashes = await withSenderLock(admin.address, async () => {
    const h1 = await wallet.sendTransaction({ to: address, value: parseEther("2"), account: admin, chain: wallet.chain });
    await client.waitForTransactionReceipt({ hash: h1 });
    const h2 = await wallet.writeContract({ address: d.token, abi: tokenAbi, functionName: "transfer", args: [address, parseUnits("200", 18)], account: admin, chain: wallet.chain });
    await client.waitForTransactionReceipt({ hash: h2 });
    return [h1, h2];
  });
  return { ethTx: hashes[0], tokenTx: hashes[1] };
}

/** Reverts the LOCAL chain to the post-deployment snapshot and clears chain-linked demo data. */
export async function resetDemo() {
  requireDemo();
  const d = requireDeployment();
  const client = publicClient();
  const stored = await prisma.demoState.findUnique({ where: { id: "baseline" } });
  const snapshot = stored?.snapshotId ?? d.baselineSnapshot;
  if (!snapshot) throw new ApiError(409, "no_snapshot", "No baseline snapshot. Restart the local stack.");
  const ok = await client.request({ method: "evm_revert" as never, params: [snapshot] as never }).catch(() => false);
  if (!ok) throw new ApiError(409, "snapshot_lost", "The local chain was restarted, so the snapshot is gone. Stop and re-run the start script.");
  const next = (await client.request({ method: "evm_snapshot" as never, params: [] as never })) as string;
  await prisma.$transaction([
    prisma.submission.deleteMany(),
    prisma.chainTransaction.deleteMany(),
    prisma.commitment.updateMany({ data: { parentId: null } }),
    prisma.commitment.deleteMany(),
    prisma.repoEvent.deleteMany(),
    prisma.chainEventLog.deleteMany(),
    prisma.activity.deleteMany(),
    prisma.syncState.deleteMany(),
    prisma.demoState.upsert({ where: { id: "baseline" }, create: { id: "baseline", snapshotId: next }, update: { snapshotId: next } }),
  ]);
  await syncChain(true);
  return { ok: true };
}
