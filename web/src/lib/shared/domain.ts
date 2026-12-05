// Domain constants shared by server and browser code. Must stay in sync with
// contracts/contracts/CommitmentRegistry.sol.
import { keccak256, stringToHex } from "viem";

export const TOKEN_SYMBOL = "tCOC";
export const TOKEN_DECIMALS = 18;

export const TRIGGER_TYPES = [
  "CRITICAL_RELEASE",
  "SECURITY_VULNERABILITY",
  "BREAKING_RELEASE",
  "COMMITMENT_EXECUTED",
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];
export const EVENT_TRIGGER_TYPES = ["CRITICAL_RELEASE", "SECURITY_VULNERABILITY", "BREAKING_RELEASE"] as const;
export type EventTriggerType = (typeof EVENT_TRIGGER_TYPES)[number];

/** Solidity enum Trigger { None, CriticalRelease, SecurityVulnerability, BreakingRelease, CommitmentExecuted } */
export const TRIGGER_TO_ONCHAIN: Record<TriggerType, number> = {
  CRITICAL_RELEASE: 1,
  SECURITY_VULNERABILITY: 2,
  BREAKING_RELEASE: 3,
  COMMITMENT_EXECUTED: 4,
};
export const ONCHAIN_TO_TRIGGER: Record<number, TriggerType> = {
  1: "CRITICAL_RELEASE",
  2: "SECURITY_VULNERABILITY",
  3: "BREAKING_RELEASE",
  4: "COMMITMENT_EXECUTED",
};

export const TRIGGER_LABELS: Record<TriggerType, string> = {
  CRITICAL_RELEASE: "Critical release",
  SECURITY_VULNERABILITY: "Security vulnerability",
  BREAKING_RELEASE: "Breaking release",
  COMMITMENT_EXECUTED: "Previous commitment executed",
};

export const ONCHAIN_STATUSES = ["CREATED", "FUNDED", "ACTIVE", "APPROVED", "EXECUTED", "REFUNDED"] as const;
export type OnchainStatus = (typeof ONCHAIN_STATUSES)[number];
/** Solidity enum Status { None, Created, Funded, Active, Approved, Executed, Refunded } */
export const ONCHAIN_STATUS_FROM_INDEX: Record<number, OnchainStatus | null> = {
  0: null,
  1: "CREATED",
  2: "FUNDED",
  3: "ACTIVE",
  4: "APPROVED",
  5: "EXECUTED",
  6: "REFUNDED",
};

/** Display status adds derived states: Pending (not yet on-chain) and Expired. */
export type DisplayStatus = OnchainStatus | "EXPIRED" | "PENDING";
export const DISPLAY_STATUSES: DisplayStatus[] = [
  "CREATED", "FUNDED", "ACTIVE", "APPROVED", "EXECUTED", "EXPIRED", "REFUNDED",
];
export const STATUS_LABELS: Record<DisplayStatus, string> = {
  PENDING: "Awaiting confirmation",
  CREATED: "Created",
  FUNDED: "Funded",
  ACTIVE: "Active",
  APPROVED: "Approved",
  EXECUTED: "Executed",
  EXPIRED: "Expired",
  REFUNDED: "Refunded",
};
export const STATUS_HELP: Record<DisplayStatus, string> = {
  PENDING: "The creation transaction has not been confirmed on-chain yet.",
  CREATED: "Recorded on-chain. Escrow has not been deposited yet.",
  FUNDED: "Escrow is locked in the contract. Waiting for the trigger event.",
  ACTIVE: "The trigger occurred. Contributors can submit migrations for review.",
  APPROVED: "A maintainer approved a specific contributor. Ready to execute.",
  EXECUTED: "The bounty was paid to the approved contributor.",
  EXPIRED: "The deadline passed before execution. The funder may claim a refund.",
  REFUNDED: "The escrow was returned to the funder after the deadline.",
};

export function displayStatus(
  status: OnchainStatus | null | undefined,
  deadline: Date | string,
  now: Date = new Date(),
): DisplayStatus {
  if (!status) return "PENDING";
  if (status === "EXECUTED" || status === "REFUNDED") return status;
  if (new Date(deadline).getTime() < now.getTime()) return "EXPIRED";
  return status;
}

export function projectKey(slug: string): `0x${string}` {
  return keccak256(stringToHex(`coc:project:${slug}`));
}

export const PROJECT_SLUGS = ["library-a", "project-b", "project-c"] as const;

/** Accepted pull request references. URLs are never fetched by the server. */
export const PR_URL_PATTERNS = [
  /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}\/pull\/\d{1,7}$/,
  /^https:\/\/gitlab\.com\/[A-Za-z0-9._/-]{1,150}\/-\/merge_requests\/\d{1,7}$/,
];
export const SIMULATED_PR_PATTERN = /^SIM-PR-\d{1,6}$/;

export function isAllowedPrReference(value: string): boolean {
  return SIMULATED_PR_PATTERN.test(value) || PR_URL_PATTERNS.some((p) => p.test(value));
}
