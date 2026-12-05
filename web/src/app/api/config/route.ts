import { route } from "@/lib/server/http";
import { env } from "@/lib/server/env";
import { getDeployment } from "@/lib/server/chain";

/** Public, non-secret configuration for the browser. */
export const GET = route({ auth: "none" }, async () => {
  const e = env();
  const d = getDeployment();
  return {
    chainId: e.CHAIN_ID,
    networkName: e.networkName,
    isLocalChain: e.isLocalChain,
    demoMode: e.demoEnabled,
    showcaseMode: e.showcaseMode,
    explorerUrl: e.EXPLORER_URL ?? null,
    rpcUrlForWallet: e.isLocalChain ? e.RPC_URL : null,
    contracts: d ? { registry: d.registry, token: d.token, deployBlock: d.deployBlock, eventAdapter: d.eventAdapter } : null,
  };
});
