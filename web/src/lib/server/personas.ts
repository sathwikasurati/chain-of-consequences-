import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { mnemonicToAccount } from "viem/accounts";
import { env } from "./env";
import { fromRoot } from "./paths";
import defaultPersonasConfig from "./personas.default.json";

export type Persona = {
  key: string;
  index: number;
  name: string;
  title: string;
  admin?: boolean;
  memberships: { project: string; roles: ("OWNER" | "MAINTAINER")[] }[];
};

type Config = { personas: Persona[]; serviceAccounts: Record<string, { index: number; name: string }> };
let cfg: Config | null = null;

export function personaConfig(): Config {
  if (!cfg) {
    const diskPath = fromRoot("config/personas.json");
    cfg = existsSync(diskPath)
      ? (JSON.parse(readFileSync(diskPath, "utf8")) as Config)
      : (defaultPersonasConfig as Config);
  }
  return cfg;
}

/** Demo personas with their public addresses (local chain only). */
export function demoPersonas(): (Persona & { address: `0x${string}` })[] {
  const e = env();
  if (!e.demoEnabled || !e.COC_DEV_MNEMONIC) return [];
  return personaConfig().personas.map((p) => ({
    ...p,
    address: mnemonicToAccount(e.COC_DEV_MNEMONIC!, { addressIndex: p.index }).address,
  }));
}

export function personaByKey(key: string) {
  return demoPersonas().find((p) => p.key === key) ?? null;
}

export function personaByAddress(address: string) {
  return demoPersonas().find((p) => p.address.toLowerCase() === address.toLowerCase()) ?? null;
}
