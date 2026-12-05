import { route } from "@/lib/server/http";
import { buildCall, encodeCall, preflight, sendAsDemo } from "@/lib/server/transactions";
import { txPrepareSchema } from "@/lib/shared/schemas";
import { env } from "@/lib/server/env";

/**
 * Authorises and simulates a contract call.
 *  - Browser wallet sessions receive the exact transaction to sign (to, data, chainId).
 *  - Local demo identities: the server signs with the identity's disposable dev key,
 *    waits for the receipt and returns the real transaction hash.
 */
export const POST = route({ auth: "required", body: txPrepareSchema }, async ({ body, session }) => {
  const user = session!.user;
  const call = await buildCall(user, body);
  if (user.isDemo && env().demoEnabled) {
    const outcome = await sendAsDemo(user, call);
    return { mode: "demo", summary: call.summary, commitmentId: call.commitmentId, tx: outcome };
  }
  await preflight(call, user.address);
  return { mode: "wallet", summary: call.summary, commitmentId: call.commitmentId, request: encodeCall(call) };
});
