import "server-only";
import { registryAbi } from "@/lib/chain/abi";
import { TRIGGER_LABELS, TRIGGER_TO_ONCHAIN, type EventTriggerType } from "@/lib/shared/domain";
import { prisma } from "./db";
import { ApiError, chainApiError, conflict, notFound } from "./errors";
import { eventAdapterAccount, publicClient, requireDeployment, walletFor, withSenderLock } from "./chain";
import { eventKey } from "./hashing";
import { syncChain } from "./indexer";
import { trackTransaction } from "./transactions";

export type IncomingRepoEvent = {
  projectSlug: string;
  type: EventTriggerType;
  version: string;
  title: string;
  advisoryId: string | null;
  idempotencyKey: string;
  source: "SIMULATED" | "WEBHOOK";
  createdById: string | null;
};

/**
 * The event adapter: turns a repository event into a single on-chain submitEvent call,
 * activating every funded commitment that waits for exactly this (project, event type).
 * Idempotent by idempotencyKey; replay-safe by eventKey (DB unique + on-chain check).
 */
export async function processRepoEvent(input: IncomingRepoEvent) {
  const d = requireDeployment();
  const project = await prisma.project.findUnique({ where: { slug: input.projectSlug } });
  if (!project) throw notFound("Project");

  const prior = await prisma.repoEvent.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) return { event: prior, replayed: true };

  const key = eventKey(d.chainId, d.registry, project.slug, input.type, input.version);
  const duplicate = await prisma.repoEvent.findUnique({ where: { eventKey: key } });
  if (duplicate) {
    throw conflict("This release event has already been reported. Duplicate events are rejected.", { eventKey: key });
  }

  await syncChain(true);
  const now = new Date();
  const waiting = await prisma.commitment.findMany({
    where: {
      contractAddress: d.registry, status: "FUNDED", triggerType: input.type, sourceProjectId: project.id,
      deadline: { gt: now }, onchainId: { not: null },
    },
    orderBy: { onchainId: "asc" },
    take: 10,
  });
  const ids = waiting.map((c) => BigInt(c.onchainId!));

  const event = await prisma.repoEvent.create({
    data: {
      projectId: project.id, type: input.type, version: input.version, title: input.title, advisoryId: input.advisoryId,
      source: input.source, eventKey: key, idempotencyKey: input.idempotencyKey, createdById: input.createdById,
      matchedOnchainIds: ids.map(Number),
    },
  });
  await prisma.activity.create({
    data: {
      kind: "repo_event", isSimulated: input.source === "SIMULATED", projectId: project.id, message:
        `${project.label} published ${input.version}: ${TRIGGER_LABELS[input.type].toLowerCase()} (${input.source === "SIMULATED" ? "simulated repository event" : "webhook"}).`,
    },
  });

  const account = eventAdapterAccount();
  const wallet = walletFor(account);
  const args = [key, project.onchainKey as `0x${string}`, TRIGGER_TO_ONCHAIN[input.type], ids] as const;
  try {
    await publicClient().simulateContract({ account, address: d.registry, abi: registryAbi, functionName: "submitEvent", args });
    const hash = await withSenderLock(account.address, () =>
      wallet.writeContract({ address: d.registry, abi: registryAbi, functionName: "submitEvent", args, account, chain: wallet.chain }),
    );
    await prisma.repoEvent.update({ where: { id: event.id }, data: { status: "SUBMITTED", txHash: hash } });
    const outcome = await trackTransaction({
      hash, action: "submitEvent", from: account.address, commitmentId: waiting[0]?.id ?? null, userId: input.createdById, viaDemoSigner: false,
    });
    const final = await prisma.repoEvent.update({
      where: { id: event.id },
      data: { status: outcome.status === "CONFIRMED" ? "CONFIRMED" : "FAILED", error: outcome.status === "CONFIRMED" ? null : `Transaction ${outcome.status.toLowerCase()}` },
    });
    return { event: final, replayed: false, tx: outcome, activated: ids.length };
  } catch (e) {
    const err = e instanceof ApiError ? e : chainApiError(e);
    await prisma.repoEvent.update({ where: { id: event.id }, data: { status: "FAILED", error: err.message.slice(0, 300) } });
    throw err;
  }
}
