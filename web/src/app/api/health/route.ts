import { route } from "@/lib/server/http";
import { env } from "@/lib/server/env";
import { prisma } from "@/lib/server/db";
import { getDeployment, publicClient } from "@/lib/server/chain";

export const GET = route({ auth: "none" }, async () => {
  if (env().showcaseMode) {
    return {
      database: "local-only",
      chain: { status: "local-only", block: null },
      contract: "local-only",
      showcaseMode: true,
    };
  }
  const [db, chain] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => "ok").catch(() => "unavailable"),
    publicClient().getBlockNumber().then((b) => ({ status: "ok", block: b.toString() })).catch(() => ({ status: "unavailable", block: null })),
  ]);
  const d = getDeployment();
  let contract = "not-deployed";
  if (d && chain.status === "ok") {
    const code = await publicClient().getCode({ address: d.registry }).catch(() => undefined);
    contract = code && code !== "0x" ? "ok" : "missing";
  }
  return { database: db, chain, contract };
});
