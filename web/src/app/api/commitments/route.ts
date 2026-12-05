import { getAddress, parseUnits } from "viem";
import { z } from "zod";
import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { syncChain } from "@/lib/server/indexer";
import { listCommitments } from "@/lib/server/queries";
import { requireProjectRole, sameAddress } from "@/lib/server/authz";
import { badRequest, conflict, notFound } from "@/lib/server/errors";
import { requireDeployment } from "@/lib/server/chain";
import { hashRecord, salt } from "@/lib/server/hashing";
import { createCommitmentSchema } from "@/lib/shared/schemas";
import { DISPLAY_STATUSES, displayStatus } from "@/lib/shared/domain";

const listQuery = z.object({
  q: z.string().max(80).optional(),
  status: z.enum(["ALL", "PENDING", ...DISPLAY_STATUSES]).default("ALL"),
  project: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
});

export const GET = route({ auth: "optional" }, async ({ req }) => {
  const p = listQuery.parse(Object.fromEntries(req.nextUrl.searchParams));
  if (env().showcaseMode) return { commitments: [], showcaseMode: true };
  await syncChain();
  return { commitments: await listCommitments({ q: p.q, status: p.status as never, project: p.project }) };
});

/**
 * Step 1 of creation: validates the form, checks project ownership and stores the
 * off-chain metadata. Returns the record whose metadata hash the on-chain
 * createCommitment call must carry.
 */
export const POST = route({ auth: "required", body: createCommitmentSchema }, async ({ body, session }) => {
  const user = session!.user;
  const d = requireDeployment();
  const project = await prisma.project.findUnique({ where: { slug: body.projectSlug } });
  if (!project) throw notFound("Project");
  requireProjectRole(user, project.id, ["OWNER"], "Only the project owner can create commitments for this project.");

  let sourceProjectId: string | null = null;
  let parentId: string | null = null;
  let parentOnchainId: number | null = null;
  if (body.triggerType === "COMMITMENT_EXECUTED") {
    await syncChain(true);
    const parent = await prisma.commitment.findUnique({ where: { id: body.parentCommitmentId! } });
    if (!parent || !parent.onchainId || !sameAddress(parent.contractAddress, d.registry)) throw notFound("Parent commitment");
    const st = displayStatus(parent.status, parent.deadline);
    if (st === "EXECUTED" || st === "REFUNDED" || st === "EXPIRED") throw conflict("The selected commitment is already closed. Choose an open commitment.");
    if (parent.projectId === project.id) throw badRequest("Choose a commitment funded by another project.");
    parentId = parent.id;
    parentOnchainId = parent.onchainId;
  } else {
    const source = await prisma.project.findUnique({
      where: { slug: body.sourceProjectSlug! },
      include: { dependents: { where: { projectId: project.id } } },
    });
    if (!source) throw notFound("Source project");
    if (source.dependents.length === 0) throw badRequest(`${project.label} does not depend on ${source.label}.`);
    sourceProjectId = source.id;
  }

  // Maintainer must be a registered maintainer of the funding project.
  const maintainer = await prisma.user.findUnique({
    where: { address: getAddress(body.maintainerAddress) },
    include: { memberships: { where: { projectId: project.id, role: "MAINTAINER" } } },
  });
  if (!maintainer || maintainer.memberships.length === 0) {
    throw badRequest("The maintainer must be a registered maintainer of this project.", { fields: [{ path: "maintainerAddress", message: "Not a maintainer of this project." }] });
  }

  const amount = parseUnits(body.amount, 18).toString();
  const deadline = new Date(Math.floor(new Date(body.deadline).getTime() / 1000) * 1000);
  const record = {
    v: 1, chainId: d.chainId, registry: d.registry.toLowerCase(), project: project.slug, title: body.title,
    trigger: body.triggerType, source: body.sourceProjectSlug, parent: parentOnchainId, condition: body.conditionText,
    action: body.actionText, recipientRule: body.recipientRule, amount, deadline: Math.floor(deadline.getTime() / 1000),
    maintainer: maintainer.address.toLowerCase(), funder: user.address.toLowerCase(), salt: salt(),
  };
  const metadataHash = hashRecord(record);
  const c = await prisma.commitment.create({
    data: {
      chainId: d.chainId, contractAddress: d.registry, metadataHash, projectId: project.id, createdById: user.id,
      title: body.title, conditionText: body.conditionText, actionText: body.actionText, recipientRule: body.recipientRule,
      triggerType: body.triggerType, sourceProjectId, parentId, amount, deadline,
      maintainerAddress: maintainer.address, funderAddress: user.address,
    },
  });
  return { id: c.id, metadataHash, record };
});
