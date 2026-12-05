import { route } from "@/lib/server/http";
import { trackTransaction, verifyWalletTx } from "@/lib/server/transactions";
import { txTrackSchema } from "@/lib/shared/schemas";
import { prisma } from "@/lib/server/db";
import { notFound } from "@/lib/server/errors";

/** Records a wallet-signed transaction and waits (bounded) for its receipt. */
export const POST = route({ auth: "required", body: txTrackSchema }, async ({ body, session }) => {
  const user = session!.user;
  const hash = body.hash.toLowerCase() as `0x${string}`;
  const commitment = body.commitmentId ? await prisma.commitment.findUnique({ where: { id: body.commitmentId } }) : null;
  if (body.commitmentId && !commitment) throw notFound("Commitment");
  await verifyWalletTx(hash, user, body.action, commitment);
  const outcome = await trackTransaction({
    hash, action: body.action, from: user.address, commitmentId: body.commitmentId, userId: user.id, viaDemoSigner: false, timeoutMs: 45_000,
  });
  return { tx: outcome };
});
