import "server-only";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.string().url().refine((u) => u.startsWith("postgresql://") || u.startsWith("postgres://"), "must be a PostgreSQL URL"),
  APP_URL: z.string().url(),
  CHAIN_ID: z.coerce.number().int().positive(),
  RPC_URL: z.string().url().or(z.literal("")),
  DEPLOYMENT_FILE: z.string().min(1),
  COC_DEV_MNEMONIC: z.string().optional(),
  EVENT_ADAPTER_PRIVATE_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be a 32-byte hex key").optional(),
  DEMO_MODE: z.enum(["true", "false"]).default("false"),
  WEBHOOK_SECRET: z.string().min(32, "must be at least 32 characters").or(z.literal("")),
  SESSION_TTL_HOURS: z.coerce.number().min(1).max(72).default(8),
  EXPLORER_URL: z.string().url().optional(),
  NETWORK_NAME: z.string().max(40).optional(),
});

export type Env = z.infer<typeof schema> & {
  appOrigin: string;
  appHost: string;
  secureCookies: boolean;
  demoEnabled: boolean;
  isLocalChain: boolean;
  showcaseMode: boolean;
  networkName: string;
};

let cached: Env | null = null;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isShowcaseMode(): boolean {
  if (process.env.PUBLIC_SHOWCASE === "true") return true;
  if (process.env.VERCEL === "1") {
    return !process.env.DATABASE_URL;
  }
  return false;
}

/** Validates environment variables once. Throws with variable names only, never values. */
export function env(): Env {
  if (cached) return cached;

  if (isShowcaseMode()) {
    const rawHost = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? "chainofconsequences.vercel.app";
    const appUrl = rawHost.startsWith("http") ? rawHost : `https://${rawHost}`;
    const app = new URL(appUrl);
    cached = {
      NODE_ENV: "production",
      DATABASE_URL: "",
      APP_URL: app.origin,
      CHAIN_ID: 31337,
      RPC_URL: "",
      DEPLOYMENT_FILE: "",
      DEMO_MODE: "false",
      WEBHOOK_SECRET: "",
      SESSION_TTL_HOURS: 8,
      appOrigin: app.origin,
      appHost: app.host,
      secureCookies: app.protocol === "https:",
      demoEnabled: false,
      isLocalChain: false,
      showcaseMode: true,
      networkName: "Local-only chain · Public Showcase",
    };
    return cached;
  }

  const rawEnv = { ...process.env };
  if (rawEnv.VERCEL === "1") {
    if (!rawEnv.APP_URL) {
      const host = rawEnv.VERCEL_PROJECT_PRODUCTION_URL ?? rawEnv.VERCEL_URL;
      if (host) rawEnv.APP_URL = host.startsWith("http") ? host : `https://${host}`;
    }
    if (!rawEnv.CHAIN_ID) rawEnv.CHAIN_ID = "11155111";
    if (!rawEnv.DEPLOYMENT_FILE) rawEnv.DEPLOYMENT_FILE = "deployments/11155111.json";
    if (!rawEnv.RPC_URL) rawEnv.RPC_URL = "";
    if (!rawEnv.WEBHOOK_SECRET) rawEnv.WEBHOOK_SECRET = "";
  }
  const parsed = schema.safeParse(rawEnv);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server configuration: ${problems}`);
  }
  const e = parsed.data;
  const app = new URL(e.APP_URL);
  const appIsLocal = LOCAL_HOSTS.has(app.hostname);
  let rpcIsLocal = false;
  if (e.RPC_URL) {
    rpcIsLocal = LOCAL_HOSTS.has(new URL(e.RPC_URL).hostname);
  }
  const isLocalChain = e.CHAIN_ID === 31337 && rpcIsLocal;

  if (rawEnv.VERCEL !== "1" && !e.RPC_URL) {
    throw new Error("Invalid server configuration: RPC_URL: Required");
  }
  if (rawEnv.VERCEL !== "1" && !e.WEBHOOK_SECRET) {
    throw new Error("Invalid server configuration: WEBHOOK_SECRET: Required");
  }
  if (e.DEMO_MODE === "true" && !(isLocalChain && appIsLocal)) {
    throw new Error("Invalid server configuration: DEMO_MODE=true is only allowed with a local chain (31337) and a localhost APP_URL.");
  }
  if (!appIsLocal && app.protocol !== "https:") {
    throw new Error("Invalid server configuration: APP_URL must use https outside localhost.");
  }
  if (!isLocalChain && e.COC_DEV_MNEMONIC) {
    throw new Error("Invalid server configuration: COC_DEV_MNEMONIC must not be set for public networks.");
  }
  if (rawEnv.VERCEL !== "1" && !isLocalChain && !e.EVENT_ADAPTER_PRIVATE_KEY) {
    throw new Error("Invalid server configuration: EVENT_ADAPTER_PRIVATE_KEY is required for public networks.");
  }
  if (isLocalChain && !e.COC_DEV_MNEMONIC && !e.EVENT_ADAPTER_PRIVATE_KEY) {
    throw new Error("Invalid server configuration: COC_DEV_MNEMONIC is required for the local chain.");
  }

  cached = {
    ...e,
    appOrigin: app.origin,
    appHost: app.host,
    secureCookies: app.protocol === "https:",
    demoEnabled: e.DEMO_MODE === "true",
    isLocalChain,
    showcaseMode: false,
    networkName: e.NETWORK_NAME ?? (isLocalChain ? "Local Hardhat (31337)" : e.CHAIN_ID === 11155111 ? "Sepolia testnet" : `Chain ${e.CHAIN_ID}`),
  };
  return cached;
}
