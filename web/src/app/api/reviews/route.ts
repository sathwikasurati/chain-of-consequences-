import { route } from "@/lib/server/http";
import { syncChain } from "@/lib/server/indexer";
import { pendingReviewsFor } from "@/lib/server/queries";

export const GET = route({ auth: "required" }, async ({ session }) => {
  await syncChain();
  return { reviews: await pendingReviewsFor(session!.user) };
});
