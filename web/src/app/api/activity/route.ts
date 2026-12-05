import { route } from "@/lib/server/http";
import { env } from "@/lib/server/env";
import { syncChain } from "@/lib/server/indexer";
import { timeline } from "@/lib/server/queries";
import { z } from "zod";

const q = z.object({
  layer: z.enum(["all", "onchain", "offchain"]).default("all"),
  commitment: z.string().cuid().optional(),
  limit: z.coerce.number().int().min(1).max(300).default(150),
});

export const GET = route({ auth: "optional" }, async ({ req }) => {
  const p = q.parse(Object.fromEntries(req.nextUrl.searchParams));
  if (env().showcaseMode) return { items: [], showcaseMode: true };
  await syncChain();
  return { items: await timeline({ layer: p.layer, commitmentId: p.commitment, limit: p.limit }) };
});
