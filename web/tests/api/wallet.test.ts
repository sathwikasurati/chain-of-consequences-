// Wallet (non-demo) path: SIWE sign-in with a fresh key, then real transactions sent
// from that key. /api/tx/track must only accept transactions that match the action.
import { describe, it, expect, beforeAll } from "vitest";
import { createWalletClient, createPublicClient, http, parseUnits, defineChain, type Hash } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { tokenAbi } from "@/lib/chain/abi";
import { Client } from "./client";

const account = privateKeyToAccount(generatePrivateKey());
const c = new Client("wallet");
let cfg: { chainId: number; rpcUrlForWallet: string; contracts: { registry: `0x${string}`; token: `0x${string}` } };
let wallet: ReturnType<typeof createWalletClient>;
let pub: ReturnType<typeof createPublicClient>;

async function send(fn: "transfer" | "approve", to: `0x${string}`): Promise<Hash> {
  const hash = await wallet.writeContract({ address: cfg.contracts.token, abi: tokenAbi, functionName: fn, args: [to, parseUnits("1", 18)], account, chain: wallet.chain });
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}

describe("wallet sign-in and transaction verification", () => {
  beforeAll(async () => {
    cfg = (await c.req("/api/config")).json;
    const chain = defineChain({ id: cfg.chainId, name: "local", nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [cfg.rpcUrlForWallet] } } });
    wallet = createWalletClient({ chain, transport: http() });
    pub = createPublicClient({ chain, transport: http() });
  });

  it("rejects a SIWE signature from a different key", async () => {
    const n = await c.req("/api/auth/nonce", { body: { address: account.address } });
    const other = privateKeyToAccount(generatePrivateKey());
    const r = await c.req("/api/auth/verify", { body: { message: n.json.message, signature: await other.signMessage({ message: n.json.message }) } });
    expect(r.status).toBe(401);
  });

  it("signs in with a valid SIWE signature, and the nonce cannot be reused", async () => {
    const n = await c.req("/api/auth/nonce", { body: { address: account.address } });
    const signature = await account.signMessage({ message: n.json.message });
    const r = await c.req("/api/auth/verify", { body: { message: n.json.message, signature } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    c.csrf = r.json.csrfToken;
    expect((await c.req("/api/me")).json.user.address).toBe(account.address);
    const replay = await new Client("replay").req("/api/auth/verify", { body: { message: n.json.message, signature } });
    expect(replay.status).toBe(401);
  });

  it("funds the wallet from the local faucet once", async () => {
    const r = await c.req("/api/demo/faucet", { method: "POST" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await c.req("/api/demo/faucet", { method: "POST" })).status).toBe(409);
  });

  it("rejects a transaction that does not match the declared action", async () => {
    const transfer = await send("transfer", cfg.contracts.registry);
    const r = await c.req("/api/tx/track", { body: { hash: transfer, action: "approveToken", commitmentId: null } });
    expect(r.status).toBe(400);
    expect(r.json.error.message).toMatch(/does not match/);
  });

  it("rejects a token approval for a spender other than the registry", async () => {
    const approveOther = await send("approve", privateKeyToAccount(generatePrivateKey()).address);
    const r = await c.req("/api/tx/track", { body: { hash: approveOther, action: "approveToken", commitmentId: null } });
    expect(r.status).toBe(400);
  });

  it("rejects a transaction sent by someone else", async () => {
    const other = new Client("other");
    await other.login("contributor-2");
    const mine = await send("approve", cfg.contracts.registry);
    const r = await other.req("/api/tx/track", { body: { hash: mine, action: "approveToken", commitmentId: null } });
    expect(r.status).toBe(403);
  });

  it("accepts and records a matching transaction", async () => {
    const ok = await send("approve", cfg.contracts.registry);
    const r = await c.req("/api/tx/track", { body: { hash: ok, action: "approveToken", commitmentId: null } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.tx.status).toBe("CONFIRMED");
  });
});
