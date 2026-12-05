import { route } from "@/lib/server/http";
import { syncChain } from "@/lib/server/indexer";
import { commitmentDetail, readEscrow } from "@/lib/server/queries";
import { notFound } from "@/lib/server/errors";
import { z } from "zod";

export const GET = route<undefined, { id: string }>({ auth: "optional" }, async ({ params, session }) => {
  const id = z.string().cuid().safeParse(params.id);
  if (!id.success) throw notFound("Commitment");
  await syncChain();
  const detail = await commitmentDetail(id.data, session?.user ?? null);
  if (!detail) throw notFound("Commitment");
  return { ...detail, escrow: await readEscrow() };
});
