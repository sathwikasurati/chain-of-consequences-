import { route } from "@/lib/server/http";
import { faucet, requireDemo } from "@/lib/server/demo";
import { forbidden } from "@/lib/server/errors";

/** Local chain only: gives a signed-in browser wallet test ETH and test tokens. */
export const POST = route({ auth: "required", limit: "auth" }, async ({ session }) => {
  requireDemo();
  if (session!.user.isDemo) throw forbidden("Demo identities are funded at deployment.");
  return faucet(session!.user.address);
});
