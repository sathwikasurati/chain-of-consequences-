import "server-only";
import { randomBytes } from "node:crypto";
import { getAddress, type Account } from "viem";
import { createSiweMessage, parseSiweMessage, verifySiweMessage } from "viem/siwe";
import { prisma } from "./db";
import { env } from "./env";
import { ApiError } from "./errors";
import { publicClient } from "./chain";

const NONCE_TTL_MS = 5 * 60_000;
export const SIWE_STATEMENT = "Sign in to Chain of Consequences. This signature does not send a transaction or cost gas.";

export async function issueNonce(): Promise<{ nonce: string; expiresAt: Date }> {
  // 128 bits, alphanumeric as EIP-4361 requires.
  const nonce = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + NONCE_TTL_MS);
  await prisma.authNonce.create({ data: { nonce, expiresAt } });
  if (Math.random() < 0.05) {
    await prisma.authNonce.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 3_600_000) } } });
  }
  return { nonce, expiresAt };
}

const invalid = (msg = "The sign-in request is invalid or has expired. Please try again.") =>
  new ApiError(401, "siwe_invalid", msg);

/**
 * Verifies an EIP-4361 message: domain, URI origin, chain ID, freshness, a single-use
 * server nonce, and the signature itself (EOA or ERC-1271 via the chain).
 * Returns the checksummed signer address.
 */
export async function verifySiwe(message: string, signature: `0x${string}`): Promise<`0x${string}`> {
  const e = env();
  const fields = parseSiweMessage(message);
  if (!fields.address || !fields.nonce || !fields.domain || !fields.uri || !fields.chainId || !fields.issuedAt) {
    throw invalid();
  }
  if (fields.domain !== e.appHost) throw invalid("This sign-in message was created for a different website.");
  let uriOrigin: string;
  try {
    uriOrigin = new URL(fields.uri).origin;
  } catch {
    throw invalid();
  }
  if (uriOrigin !== e.appOrigin) throw invalid("This sign-in message was created for a different website.");
  if (fields.chainId !== e.CHAIN_ID) throw invalid(`Switch your wallet to ${e.networkName} and try again.`);
  if (fields.version !== "1") throw invalid();
  const issued = fields.issuedAt.getTime();
  if (Math.abs(Date.now() - issued) > NONCE_TTL_MS) throw invalid();
  if (fields.expirationTime && fields.expirationTime.getTime() < Date.now()) throw invalid();
  if (fields.notBefore && fields.notBefore.getTime() > Date.now()) throw invalid();

  const valid = await verifySiweMessage(publicClient(), {
    message,
    signature,
    domain: e.appHost,
    nonce: fields.nonce,
    address: fields.address,
    time: new Date(),
  }).catch(() => false);
  if (!valid) throw invalid("The signature could not be verified.");

  // Consume the nonce atomically: a replayed message fails here.
  const consumed = await prisma.authNonce.updateMany({
    where: { nonce: fields.nonce, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (consumed.count !== 1) throw invalid();
  return getAddress(fields.address);
}

export function buildSiweMessage(address: `0x${string}`, nonce: string): string {
  const e = env();
  const now = new Date();
  return createSiweMessage({
    address,
    chainId: e.CHAIN_ID,
    domain: e.appHost,
    nonce,
    uri: e.appOrigin,
    version: "1",
    statement: SIWE_STATEMENT,
    issuedAt: now,
    expirationTime: new Date(now.getTime() + NONCE_TTL_MS),
  });
}

/** Demo Mode only: the server signs a standard SIWE message with a local demo key, then verifies it normally. */
export async function demoSignIn(account: Account): Promise<`0x${string}`> {
  if (!env().demoEnabled || !account.signMessage) throw new ApiError(403, "demo_disabled", "Demo Mode is disabled.");
  const { nonce } = await issueNonce();
  const message = buildSiweMessage(account.address, nonce);
  const signature = await account.signMessage({ message });
  return verifySiwe(message, signature);
}
