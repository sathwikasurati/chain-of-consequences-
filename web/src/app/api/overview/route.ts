import { route } from "@/lib/server/http";
import { env } from "@/lib/server/env";
import { syncChain } from "@/lib/server/indexer";
import { overview, timeline } from "@/lib/server/queries";

export const GET = route({ auth: "optional" }, async ({ session }) => {
  if (env().showcaseMode) {
    return {
      stats: {
        connectedProjects: 3,
        totalCommitments: 0,
        activeCommitments: 0,
        waitingCommitments: 0,
        completedCommitments: 0,
        pendingApprovals: 0,
        myPendingReviews: 0,
        escrow: null,
      },
      recent: [],
      chain: { ok: false, reason: "Local-only in public showcase" },
      showcaseMode: true,
    };
  }
  const sync = await syncChain();
  const [stats, recent] = await Promise.all([overview(session?.user ?? null), timeline({ layer: "all", limit: 8 })]);
  return { stats, recent, chain: sync.ok ? { ok: true, block: sync.block.toString() } : { ok: false, reason: sync.reason } };
});
