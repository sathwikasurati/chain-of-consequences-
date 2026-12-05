import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { syncChain } from "@/lib/server/indexer";
import { conflict, forbidden, notFound } from "@/lib/server/errors";
import { sameAddress, hasProjectRole } from "@/lib/server/authz";
import { hashRecord, salt } from "@/lib/server/hashing";
import { displayStatus, SIMULATED_PR_PATTERN } from "@/lib/shared/domain";
import { submissionSchema } from "@/lib/shared/schemas";
import { Prisma } from "@/generated/prisma/client";

/** A signed-in contributor submits migration work for an active commitment. */
export const POST = route({ auth: "required", body: submissionSchema }, async ({ body, session }) => {
  const user = session!.user;
  await syncChain(true);
  const c = await prisma.commitment.findUnique({ where: { id: body.commitmentId } });
  if (!c || !c.onchainId) throw notFound("Commitment");
  const st = displayStatus(c.status, c.deadline);
  if (st !== "ACTIVE") {
    throw conflict(st === "EXPIRED" ? "The deadline has passed." : "Submissions are only accepted while the commitment is active.");
  }
  // Conflict of interest: the approving maintainer and the funding team cannot claim the bounty.
  if (sameAddress(user.address, c.maintainerAddress) || hasProjectRole(user, c.projectId, ["OWNER", "MAINTAINER"])) {
    throw forbidden("Members of the funding project cannot submit for their own bounty.");
  }
  const record = {
    v: 1, commitment: c.onchainId, registry: c.contractAddress.toLowerCase(), contributor: user.address.toLowerCase(),
    pr: body.prReference, description: body.description, salt: salt(),
  };
  try {
    const s = await prisma.submission.create({
      data: {
        commitmentId: c.id, contributorId: user.id, contributorAddress: user.address, prUrl: body.prReference,
        prIsSimulated: SIMULATED_PR_PATTERN.test(body.prReference), description: body.description, submissionHash: hashRecord(record),
      },
    });
    await prisma.activity.create({
      data: {
        kind: "submission", commitmentId: c.id, projectId: c.projectId, actorAddress: user.address,
        message: `${user.displayName ?? user.address} submitted ${s.prIsSimulated ? "simulated " : ""}migration ${body.prReference} for commitment #${c.onchainId}.`,
      },
    });
    return { id: s.id, submissionHash: s.submissionHash };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw conflict("You have already submitted this pull request for this commitment.");
    }
    throw e;
  }
});
