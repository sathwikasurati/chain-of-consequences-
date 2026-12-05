import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { canReviewCommitment } from "@/lib/server/authz";
import { conflict, forbidden, notFound } from "@/lib/server/errors";
import { rejectSchema } from "@/lib/shared/schemas";
import { z } from "zod";

/** Off-chain rejection with a reason. The commitment stays active until its deadline. */
export const POST = route<z.infer<typeof rejectSchema>, { id: string }>({ auth: "required", body: rejectSchema }, async ({ params, body, session }) => {
  const id = z.string().cuid().safeParse(params.id);
  if (!id.success) throw notFound("Submission");
  const s = await prisma.submission.findUnique({ where: { id: id.data }, include: { commitment: true } });
  if (!s) throw notFound("Submission");
  if (!canReviewCommitment(session!.user, s.commitment)) {
    throw forbidden("Only the maintainer named in this commitment can review its submissions.");
  }
  const updated = await prisma.submission.updateMany({
    where: { id: s.id, status: "PENDING" },
    data: { status: "REJECTED", rejectionReason: body.reason, reviewedById: session!.user.id, reviewedAt: new Date() },
  });
  if (updated.count !== 1) throw conflict("This submission has already been reviewed.");
  await prisma.activity.create({
    data: {
      kind: "rejection", commitmentId: s.commitmentId, projectId: s.commitment.projectId, actorAddress: session!.user.address,
      message: `A maintainer rejected a submission for commitment #${s.commitment.onchainId}. The commitment remains active.`,
    },
  });
  return { ok: true };
});
