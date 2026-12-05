import { route } from "@/lib/server/http";
import { syncChain } from "@/lib/server/indexer";
import { overview, timeline } from "@/lib/server/queries";

export const GET = route({ auth: "optional" }, async ({ session }) => {
  const sync = await syncChain();
  const [stats, recent] = await Promise.all([overview(session?.user ?? null), timeline({ layer: "all", limit: 8 })]);
  return { stats, recent, chain: sync.ok ? { ok: true, block: sync.block.toString() } : { ok: false, reason: sync.reason } };
});
