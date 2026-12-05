import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { tokenBalance } from "@/lib/server/queries";

/** The caller's own account data. There is deliberately no endpoint to read another user's. */
export const GET = route({ auth: "required" }, async ({ session }) => {
  const u = session!.user;
  const [sessions, submissions, balance] = await Promise.all([
    prisma.session.count({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.submission.findMany({
      where: { contributorId: u.id },
      select: { id: true, status: true, prUrl: true, rejectionReason: true, createdAt: true, commitment: { select: { id: true, onchainId: true, title: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    tokenBalance(u.address),
  ]);
  return { user: u, activeSessions: sessions, submissions, balance };
});
