import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { canViewSubmission } from "@/lib/server/authz";
import { notFound } from "@/lib/server/errors";
import { z } from "zod";

/** Submission details are visible to the contributor, the project team and admins only. */
export const GET = route<undefined, { id: string }>({ auth: "required" }, async ({ params, session }) => {
  const id = z.string().cuid().safeParse(params.id);
  if (!id.success) throw notFound("Submission");
  const s = await prisma.submission.findUnique({ where: { id: id.data }, include: { commitment: true } });
  // Same response for "missing" and "not yours", so IDs cannot be probed.
  if (!s || !canViewSubmission(session!.user, s)) throw notFound("Submission");
  return {
    id: s.id, status: s.status, prReference: s.prUrl, prIsSimulated: s.prIsSimulated, description: s.description,
    rejectionReason: s.rejectionReason, contributorAddress: s.contributorAddress, commitmentId: s.commitmentId,
    submissionHash: s.submissionHash, createdAt: s.createdAt.toISOString(),
  };
});
