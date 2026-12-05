import "server-only";
import { randomBytes } from "node:crypto";
import { keccak256, stringToHex } from "viem";

/** Deterministic JSON: keys sorted recursively, so the hash is reproducible by anyone. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export const hashRecord = (record: unknown) => keccak256(stringToHex(canonicalJson(record))).toLowerCase() as `0x${string}`;
export const salt = () => `0x${randomBytes(16).toString("hex")}`;

/** Unique on-chain identifier for one upstream release event (replay protection). */
export function eventKey(chainId: number, registry: string, projectSlug: string, type: string, version: string) {
  return keccak256(stringToHex(`coc:event:${chainId}:${registry.toLowerCase()}:${projectSlug}:${type}:${version.replace(/^v/, "")}`)).toLowerCase() as `0x${string}`;
}
