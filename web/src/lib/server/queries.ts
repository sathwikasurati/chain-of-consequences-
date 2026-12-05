import "server-only";
import { registryAbi, tokenAbi } from "@/lib/chain/abi";
import { TRIGGER_LABELS, displayStatus, type DisplayStatus } from "@/lib/shared/domain";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./db";
import { canReviewCommitment, canViewSubmission, hasProjectRole, sameAddress } from "./authz";
import { explorerTxUrl, getDeployment, publicClient } from "./chain";
import type { SessionUser } from "./session";

const commitmentInclude = {
  project: true,
  sourceProject: true,
  parent: { select: { id: true, onchainId: true, title: true, status: true, deadline: true } },
  children: { select: { id: true, onchainId: true, title: true, status: true, deadline: true } },
  _count: { select: { submissions: { where: { status: "PENDING" } } } },
} satisfies Prisma.CommitmentInclude;
type CommitmentRow = Prisma.CommitmentGetPayload<{ include: typeof commitmentInclude }>;

export function commitmentDto(c: CommitmentRow, now = new Date()) {
  return {
    id: c.id,
    onchainId: c.onchainId,
    title: c.title,
    project: { id: c.project.id, slug: c.project.slug, label: c.project.label, name: c.project.name },
    triggerType: c.triggerType,
    triggerLabel: TRIGGER_LABELS[c.triggerType],
    source: c.sourceProject ? { slug: c.sourceProject.slug, label: c.sourceProject.label, name: c.sourceProject.name } : null,
    parent: c.parent ? { id: c.parent.id, onchainId: c.parent.onchainId, title: c.parent.title, displayStatus: displayStatus(c.parent.status, c.parent.deadline, now) } : null,
    children: c.children.map((k) => ({ id: k.id, onchainId: k.onchainId, title: k.title, displayStatus: displayStatus(k.status, k.deadline, now) })),
    conditionText: c.conditionText,
    actionText: c.actionText,
    recipientRule: c.recipientRule,
    amount: c.amount,
    deadline: c.deadline.toISOString(),
    maintainerAddress: c.maintainerAddress,
    funderAddress: c.funderAddress,
    status: c.status,
    displayStatus: displayStatus(c.status, c.deadline, now) as DisplayStatus,
    contributorAddress: c.contributorAddress,
    activatedAt: c.activatedAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
    pendingSubmissions: c._count.submissions,
  };
}
export type CommitmentDto = ReturnType<typeof commitmentDto>;

/** Commitments visible in lists: confirmed on-chain, on the current deployment. */
function currentWhere(): Prisma.CommitmentWhereInput {
  const d = getDeployment();
  return { contractAddress: d?.registry ?? "none", onchainId: { not: null } };
}

export async function listCommitments(filter: { q?: string; status?: DisplayStatus | "ALL"; project?: string }) {
  const where: Prisma.CommitmentWhereInput = { ...currentWhere() };
  if (filter.project) where.project = { slug: filter.project };
  const q = filter.q?.trim();
  if (q) {
    const idNum = Number(q.replace(/^#/, ""));
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { project: { name: { contains: q, mode: "insensitive" } } },
      { project: { label: { contains: q, mode: "insensitive" } } },
      { conditionText: { contains: q, mode: "insensitive" } },
      ...(Number.isInteger(idNum) && idNum > 0 && idNum < 2 ** 31 ? [{ onchainId: idNum }] : []),
    ];
  }
  const rows = await prisma.commitment.findMany({ where, include: commitmentInclude, orderBy: { onchainId: "desc" }, take: 200 });
  const now = new Date();
  const dtos = rows.map((r) => commitmentDto(r, now));
  return filter.status && filter.status !== "ALL" ? dtos.filter((d) => d.displayStatus === filter.status) : dtos;
}

export async function commitmentDetail(id: string, user: SessionUser | null) {
  const c = await prisma.commitment.findUnique({ where: { id }, include: commitmentInclude });
  if (!c) return null;
  // Unconfirmed drafts are visible only to their creator.
  if (!c.onchainId && c.createdById !== user?.id) return null;
  const d = getDeployment();
  const [subs, txs, logs] = await Promise.all([
    prisma.submission.findMany({ where: { commitmentId: c.id }, include: { contributor: true, reviewedBy: true }, orderBy: { createdAt: "asc" } }),
    prisma.chainTransaction.findMany({ where: { commitmentId: c.id }, orderBy: { createdAt: "asc" } }),
    c.onchainId
      ? prisma.chainEventLog.findMany({
          where: { contractAddress: c.contractAddress, onchainCommitmentId: c.onchainId },
          orderBy: [{ blockNumber: "asc" }, { logIndex: "asc" }],
        })
      : Promise.resolve([]),
  ]);
  const isReviewer = canReviewCommitment(user, c);
  return {
    commitment: commitmentDto(c),
    onCurrentDeployment: !!d && sameAddress(d.registry, c.contractAddress),
    viewer: {
      isFunder: !!user && sameAddress(user.address, c.funderAddress),
      isOwner: hasProjectRole(user, c.projectId, ["OWNER"]),
      isReviewer,
      isMaintainerAddress: !!user && sameAddress(user.address, c.maintainerAddress),
      signedIn: !!user,
    },
    submissions: subs.map((s) => {
      const visible = canViewSubmission(user, { contributorId: s.contributorId, commitment: c });
      return {
        id: s.id,
        status: s.status,
        createdAt: s.createdAt.toISOString(),
        contributorAddress: s.contributorAddress,
        contributorName: s.contributor.displayName,
        isMine: user?.id === s.contributorId,
        // Details are restricted to the contributor, the project team and administrators.
        restricted: !visible,
        prReference: visible ? s.prUrl : null,
        prIsSimulated: s.prIsSimulated,
        description: visible ? s.description : null,
        rejectionReason: visible ? s.rejectionReason : null,
        reviewedAt: s.reviewedAt?.toISOString() ?? null,
        reviewedBy: s.reviewedBy?.displayName ?? null,
        submissionHash: s.submissionHash,
      };
    }),
    transactions: txs.map((t) => ({
      hash: t.hash, action: t.action, status: t.status, from: t.fromAddress, blockNumber: t.blockNumber?.toString() ?? null,
      gasUsed: t.gasUsed, viaDemoSigner: t.viaDemoSigner, createdAt: t.createdAt.toISOString(), explorerUrl: explorerTxUrl(t.hash),
      replacedBy: t.replacedBy, error: t.errorMessage,
    })),
    chainEvents: logs.map((l) => ({
      name: l.eventName, txHash: l.txHash, blockNumber: l.blockNumber.toString(), logIndex: l.logIndex,
      at: l.blockTimestamp.toISOString(), args: l.args, explorerUrl: explorerTxUrl(l.txHash),
    })),
  };
}

export async function readEscrow() {
  const d = getDeployment();
  if (!d) return null;
  try {
    const client = publicClient();
    const [total, held] = await Promise.all([
      client.readContract({ address: d.registry, abi: registryAbi, functionName: "totalEscrowed" }),
      client.readContract({ address: d.token, abi: tokenAbi, functionName: "balanceOf", args: [d.registry] }),
    ]);
    return { totalEscrowed: total.toString(), contractBalance: held.toString(), registry: d.registry, token: d.token };
  } catch {
    return null;
  }
}

export async function tokenBalance(address: `0x${string}`) {
  const d = getDeployment();
  if (!d) return null;
  try {
    const client = publicClient();
    const [tok, eth] = await Promise.all([
      client.readContract({ address: d.token, abi: tokenAbi, functionName: "balanceOf", args: [address] }),
      client.getBalance({ address }),
    ]);
    return { token: tok.toString(), eth: eth.toString() };
  } catch {
    return null;
  }
}

export async function pendingReviewsFor(user: SessionUser) {
  const projectIds = user.memberships.filter((m) => m.role === "MAINTAINER").map((m) => m.projectId);
  if (projectIds.length === 0) return [];
  const subs = await prisma.submission.findMany({
    where: {
      status: "PENDING",
      commitment: { ...currentWhere(), projectId: { in: projectIds }, maintainerAddress: { equals: user.address, mode: "insensitive" } },
    },
    include: { commitment: { include: { project: true } }, contributor: true },
    orderBy: { createdAt: "asc" },
  });
  return subs.map((s) => ({
    id: s.id,
    createdAt: s.createdAt.toISOString(),
    prReference: s.prUrl,
    prIsSimulated: s.prIsSimulated,
    description: s.description,
    contributorAddress: s.contributorAddress,
    contributorName: s.contributor.displayName,
    commitment: {
      id: s.commitment.id, onchainId: s.commitment.onchainId, title: s.commitment.title, project: s.commitment.project.label,
      displayStatus: displayStatus(s.commitment.status, s.commitment.deadline), amount: s.commitment.amount,
    },
  }));
}

export async function overview(user: SessionUser | null) {
  const where = currentWhere();
  const now = new Date();
  const [projects, rows, pendingAll, escrow] = await Promise.all([
    prisma.project.count(),
    prisma.commitment.findMany({ where, select: { status: true, deadline: true } }),
    prisma.submission.count({ where: { status: "PENDING", commitment: { ...where, status: "ACTIVE" } } }),
    readEscrow(),
  ]);
  const counts: Record<DisplayStatus, number> = {
    PENDING: 0, CREATED: 0, FUNDED: 0, ACTIVE: 0, APPROVED: 0, EXECUTED: 0, EXPIRED: 0, REFUNDED: 0,
  };
  for (const r of rows) counts[displayStatus(r.status, r.deadline, now)]++;
  const myReviews = user ? (await pendingReviewsFor(user)).length : 0;
  return {
    connectedProjects: projects,
    totalCommitments: rows.length,
    activeCommitments: counts.ACTIVE + counts.APPROVED,
    waitingCommitments: counts.FUNDED,
    completedCommitments: counts.EXECUTED,
    statusCounts: counts,
    pendingApprovals: pendingAll,
    myPendingReviews: myReviews,
    escrow,
  };
}

export type TimelineItem = {
  id: string;
  at: string;
  kind: string;
  layer: "onchain" | "offchain" | "simulated";
  title: string;
  detail: string;
  commitmentId: string | null;
  onchainId: number | null;
  txHash: string | null;
  blockNumber: string | null;
  explorerUrl: string | null;
};

const EVENT_TITLES: Record<string, string> = {
  ProjectRegistered: "Project registered on-chain",
  EventAdapterUpdated: "Event adapter registered",
  CommitmentCreated: "Commitment created",
  CommitmentFunded: "Escrow funded",
  EventRecorded: "Critical event received on-chain",
  CommitmentActivated: "Commitment activated",
  Approved: "Maintainer approval",
  CommitmentExecuted: "Bounty executed",
  DependentCommitmentActivated: "Dependent commitment activated",
  Refunded: "Escrow refunded",
};

export async function timeline(opts: { layer?: "all" | "onchain" | "offchain"; commitmentId?: string; limit?: number }) {
  const d = getDeployment();
  const limit = Math.min(opts.limit ?? 100, 300);
  const commitments = await prisma.commitment.findMany({
    where: { contractAddress: d?.registry ?? "none", onchainId: { not: null } },
    select: { id: true, onchainId: true, title: true, project: { select: { label: true } }, amount: true },
  });
  const byOnchain = new Map(commitments.map((c) => [c.onchainId!, c]));
  const items: TimelineItem[] = [];

  if (opts.layer !== "offchain") {
    const logs = await prisma.chainEventLog.findMany({
      where: { contractAddress: d?.registry ?? "none", eventName: { notIn: ["ProjectRegistered", "EventAdapterUpdated"] } },
      orderBy: [{ blockNumber: "desc" }, { logIndex: "desc" }],
      take: limit,
    });
    for (const l of logs) {
      const c = l.onchainCommitmentId ? byOnchain.get(l.onchainCommitmentId) : undefined;
      const a = l.args as Record<string, string>;
      let detail = c ? `${c.project.label}: ${c.title}` : "";
      if (l.eventName === "CommitmentExecuted") detail = `Paid to ${a.contributor}. ${detail}`;
      if (l.eventName === "Approved") detail = `Contributor ${a.contributor} approved. ${detail}`;
      if (l.eventName === "EventRecorded") detail = `Event ID ${String(a.eventId).slice(0, 18)}…`;
      if (l.eventName === "DependentCommitmentActivated") detail = `Activated because commitment #${a.parentId} executed. ${detail}`;
      if (opts.commitmentId && c?.id !== opts.commitmentId) continue;
      items.push({
        id: l.id, at: l.blockTimestamp.toISOString(), kind: l.eventName, layer: "onchain",
        title: EVENT_TITLES[l.eventName] ?? l.eventName, detail: detail.trim(),
        commitmentId: c?.id ?? null, onchainId: l.onchainCommitmentId, txHash: l.txHash,
        blockNumber: l.blockNumber.toString(), explorerUrl: explorerTxUrl(l.txHash),
      });
    }
  }
  if (opts.layer !== "onchain") {
    const acts = await prisma.activity.findMany({
      where: opts.commitmentId ? { commitmentId: opts.commitmentId } : {},
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    for (const a of acts) {
      items.push({
        id: a.id, at: a.createdAt.toISOString(), kind: a.kind, layer: a.isSimulated ? "simulated" : "offchain",
        title: a.kind === "repo_event" ? "Repository event published" : a.kind === "submission" ? "Migration submitted" : a.kind === "rejection" ? "Submission rejected" : "Activity",
        detail: a.message, commitmentId: a.commitmentId, onchainId: null, txHash: null, blockNumber: null, explorerUrl: null,
      });
    }
  }
  items.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  return items.slice(0, limit);
}
