import "server-only";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new ApiError(404, "not_found", `${what} not found.`);
export const forbidden = (msg = "You do not have permission to perform this action.") => new ApiError(403, "forbidden", msg);
export const unauthorized = () => new ApiError(401, "unauthorized", "Sign in to continue.");
export const conflict = (msg: string, details?: Record<string, unknown>) => new ApiError(409, "conflict", msg, details);
export const badRequest = (msg: string, details?: Record<string, unknown>) => new ApiError(400, "bad_request", msg, details);

/** Human explanations for CommitmentRegistry custom errors. */
const REVERT_MESSAGES: Record<string, string> = {
  NotMaintainer: "Only the maintainer named in this commitment can approve it. The contract rejected the call.",
  NotFunder: "Only the account that created and funds this commitment can do this.",
  NotProjectOwner: "This wallet is not registered on-chain as the owner of the selected project.",
  NotEventAdapter: "Only a registered event adapter may submit events. The contract rejected the call.",
  EventAlreadyRecorded: "This event has already been recorded on-chain. Replays are rejected.",
  InvalidStatus: "The commitment is not in the right state for this action.",
  DeadlinePassed: "The commitment's deadline has passed, so this action is no longer allowed.",
  DeadlineNotPassed: "A refund is only possible after the deadline has passed.",
  TriggerMismatch: "The event does not match this commitment's trigger.",
  UnknownParent: "The referenced commitment does not exist yet. Dependencies must point to an earlier commitment.",
  ParentClosed: "The referenced commitment is already closed or past its deadline.",
  ParentNotExecuted: "The commitment this one depends on has not been executed yet.",
  TooManyDependents: "That commitment already has the maximum number of dependent commitments.",
  SelfApproval: "A maintainer cannot approve their own submission.",
  InvalidDeadline: "The deadline is outside the range the contract allows.",
  InvalidAmount: "The amount is outside the range the contract allows.",
  InvalidTrigger: "The trigger configuration is not valid.",
  ProjectNotRegistered: "That project is not registered on-chain.",
  UnknownCommitment: "That commitment does not exist on-chain.",
  BatchTooLarge: "Too many commitments in one event batch.",
  ERC20InsufficientAllowance: "The contract has not been approved to move enough test tokens. Approve the token first.",
  ERC20InsufficientBalance: "The wallet does not hold enough test tokens.",
  OwnableUnauthorizedAccount: "Only the contract administrator may do this.",
  ZeroAddress: "An address parameter was empty.",
  ZeroValue: "A required value was empty.",
};

export type ChainErrorInfo = { code: string; message: string; revertName?: string };

type ViemLikeError = Error & { cause?: unknown; data?: { errorName?: string }; reason?: string; shortMessage?: string };

/** Walks the `cause` chain. Matches by error name, not class identity, so it also works
 * when two copies of viem are loaded (for example after a dev-server hot reload). */
function findInChain(err: unknown, name: string): ViemLikeError | null {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 12; depth++) {
    if (cur instanceof Error && cur.name === name) return cur as ViemLikeError;
    cur = (cur as { cause?: unknown }).cause;
  }
  return null;
}

export function describeChainError(err: unknown): ChainErrorInfo {
  if (!(err instanceof Error)) return { code: "chain_error", message: "The blockchain request failed." };
  if (findInChain(err, "UserRejectedRequestError")) return { code: "user_rejected", message: "The request was rejected in the wallet." };
  const reverted = findInChain(err, "ContractFunctionRevertedError");
  if (reverted) {
    const name = reverted.data?.errorName ?? reverted.reason ?? "Reverted";
    return {
      code: "contract_revert",
      revertName: name,
      message: REVERT_MESSAGES[name] ?? `The contract rejected the transaction (${name}).`,
    };
  }
  const text = `${err.message} ${(err as ViemLikeError).shortMessage ?? ""}`;
  if (/insufficient funds/i.test(text)) {
    return { code: "insufficient_funds", message: "The account does not have enough ETH to pay for gas." };
  }
  if (/fetch failed|ECONNREFUSED|HTTP request failed/i.test(text)) {
    return { code: "chain_unavailable", message: "The blockchain node is not reachable. Is the local chain running?" };
  }
  return { code: "chain_error", message: "The blockchain request failed." };
}

export function chainApiError(err: unknown, status = 422): ApiError {
  const info = describeChainError(err);
  return new ApiError(info.code === "chain_unavailable" ? 503 : status, info.code, info.message, info.revertName ? { revert: info.revertName } : undefined);
}
