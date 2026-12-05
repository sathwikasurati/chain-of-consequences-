import { route } from "@/lib/server/http";
import { issueNonce, buildSiweMessage } from "@/lib/server/siwe";
import { addressSchema } from "@/lib/shared/schemas";
import { getAddress } from "viem";
import { z } from "zod";

/** Issues a single-use, 5-minute nonce and the exact EIP-4361 message to sign. */
export const POST = route({ auth: "none", limit: "auth", body: z.object({ address: addressSchema }).strict() }, async ({ body }) => {
  const { nonce, expiresAt } = await issueNonce();
  return { message: buildSiweMessage(getAddress(body.address), nonce), expiresAt: expiresAt.toISOString() };
});
