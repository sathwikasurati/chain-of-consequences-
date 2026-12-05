import "server-only";
import { readFileSync, statSync, existsSync } from "node:fs";
import {
  createPublicClient, createWalletClient, defineChain, getAddress, http, type Account, type Address, type Chain,
  type PublicClient, type WalletClient, type Transport,
} from "viem";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { env } from "./env";
import { ApiError } from "./errors";
import { fromRoot } from "./paths";

export type Deployment = {
  network: string;
  chainId: number;
  registry: Address;
  token: Address;
  deployBlock: number;
  deployer: Address;
  eventAdapter: Address;
  projects: Record<string, { key: `0x${string}`; owner: Address }>;
  personas: Record<string, Address>;
  deploymentTxs: { action: string; hash: `0x${string}` }[];
  baselineSnapshot: string | null;
  deployedAt: string;
};

let deploymentCache: { mtimeMs: number; value: Deployment } | null = null;

/** Reads deployments/<chainId>.json, re-reading when the file changes (e.g. after a redeploy). */
export function getDeployment(): Deployment | null {
  if (env().showcaseMode) return null;
  const file = fromRoot(env().DEPLOYMENT_FILE);
  if (!existsSync(file)) return null;
  const mtimeMs = statSync(file).mtimeMs;
  if (deploymentCache && deploymentCache.mtimeMs === mtimeMs) return deploymentCache.value;
  const raw = JSON.parse(readFileSync(file, "utf8")) as Deployment;
  if (raw.chainId !== env().CHAIN_ID) {
    throw new Error(`Deployment file is for chain ${raw.chainId} but CHAIN_ID is ${env().CHAIN_ID}.`);
  }
  const value = { ...raw, registry: getAddress(raw.registry), token: getAddress(raw.token) };
  deploymentCache = { mtimeMs, value };
  return value;
}

export function requireDeployment(): Deployment {
  const d = getDeployment();
  if (!d) {
    throw new ApiError(
      503,
      "contracts_not_deployed",
      "Smart contracts are not deployed on this network yet. Blockchain transactions are disabled until deployment completes.",
    );
  }
  return d;
}

let chainDef: Chain | null = null;
export function chain(): Chain {
  if (chainDef) return chainDef;
  const e = env();
  if (e.CHAIN_ID === 11155111) {
    chainDef = { ...sepolia, rpcUrls: { default: { http: [e.RPC_URL] } } };
  } else {
    chainDef = defineChain({
      id: e.CHAIN_ID,
      name: e.networkName,
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [e.RPC_URL] } },
    });
  }
  return chainDef;
}

const g = globalThis as unknown as { __cocPublic?: PublicClient };
export function publicClient(): PublicClient {
  if (!g.__cocPublic) {
    const rpc = env().RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
    g.__cocPublic = createPublicClient({ chain: chain(), cacheTime: 0, transport: http(rpc, { timeout: 20_000 }) }) as PublicClient;
  }
  return g.__cocPublic;
}

function devAccount(index: number): Account {
  const mnemonic = env().COC_DEV_MNEMONIC;
  if (!mnemonic || !env().isLocalChain) throw new Error("Development accounts are only available on the local chain.");
  return mnemonicToAccount(mnemonic, { addressIndex: index });
}

export function walletFor(account: Account): WalletClient<Transport, Chain, Account> {
  return createWalletClient({ account, chain: chain(), transport: http(env().RPC_URL, { timeout: 30_000 }) });
}

/** The event adapter / relayer service identity. Never exposed to the browser. */
export function eventAdapterAccount(): Account {
  const key = env().EVENT_ADAPTER_PRIVATE_KEY;
  if (key) return privateKeyToAccount(key as `0x${string}`);
  if (!env().isLocalChain) {
    throw new ApiError(503, "event_adapter_not_configured", "Event adapter is not configured yet.");
  }
  return devAccount(1);
}

/** Local-chain-only demo identity signer (key derived from the disposable dev mnemonic). */
export function demoAccount(index: number): Account {
  if (!env().demoEnabled) throw new Error("Demo Mode is disabled.");
  return devAccount(index);
}

export function deployerDevAccount(): Account {
  if (!env().demoEnabled) throw new Error("Demo Mode is disabled.");
  return devAccount(0);
}

/** Serialises transactions per sender so local nonces never collide. */
const locks = new Map<string, Promise<void>>();
export async function withSenderLock<T>(address: string, fn: () => Promise<T>): Promise<T> {
  const key = address.toLowerCase();
  const tail = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const mine = tail.then(() => gate);
  locks.set(key, mine);
  await tail;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === mine) locks.delete(key);
  }
}

export function explorerTxUrl(hash: string): string | null {
  const base = env().EXPLORER_URL;
  return base ? `${base.replace(/\/$/, "")}/tx/${hash}` : null;
}
