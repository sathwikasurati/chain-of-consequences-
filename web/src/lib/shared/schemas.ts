// Strict request schemas shared by the browser (early feedback) and the API (enforcement).
import { z } from "zod";
import { isAddress, parseUnits } from "viem";
import { EVENT_TRIGGER_TYPES, PROJECT_SLUGS, TRIGGER_TYPES, isAllowedPrReference } from "./domain";

const plainText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min, `Must be at least ${min} characters.`)
    .max(max, `Must be at most ${max} characters.`)
    // Reject control characters other than newline and tab.
    .refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), "Contains unsupported control characters.");

export const addressSchema = z
  .string()
  .trim()
  .refine((s) => isAddress(s, { strict: false }), "Enter a valid 0x wallet address.");

export const tokenAmountSchema = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,6})?$/, "Enter a positive amount with at most 6 decimal places.")
  .refine((s) => {
    try {
      const v = parseUnits(s, 18);
      return v > 0n && v <= parseUnits("1000000", 18);
    } catch {
      return false;
    }
  }, "Amount must be greater than 0 and at most 1,000,000.");

export const MIN_DEADLINE_MINUTES = 30;
export const MAX_DEADLINE_DAYS = 180;

export const createCommitmentSchema = z
  .object({
    projectSlug: z.enum(PROJECT_SLUGS),
    title: plainText(5, 120),
    triggerType: z.enum(TRIGGER_TYPES),
    sourceProjectSlug: z.enum(PROJECT_SLUGS).nullable(),
    parentCommitmentId: z.string().cuid().nullable(),
    conditionText: plainText(10, 500),
    actionText: plainText(10, 500),
    recipientRule: plainText(5, 300),
    maintainerAddress: addressSchema,
    amount: tokenAmountSchema,
    deadline: z.iso.datetime({ offset: true }),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.triggerType === "COMMITMENT_EXECUTED") {
      if (!v.parentCommitmentId) ctx.addIssue({ code: "custom", path: ["parentCommitmentId"], message: "Choose the commitment this one depends on." });
      if (v.sourceProjectSlug) ctx.addIssue({ code: "custom", path: ["sourceProjectSlug"], message: "A dependent commitment has no event source." });
    } else {
      if (!v.sourceProjectSlug) ctx.addIssue({ code: "custom", path: ["sourceProjectSlug"], message: "Choose the dependency that emits the event." });
      if (v.parentCommitmentId) ctx.addIssue({ code: "custom", path: ["parentCommitmentId"], message: "Only dependent commitments reference another commitment." });
      if (v.sourceProjectSlug === v.projectSlug) ctx.addIssue({ code: "custom", path: ["sourceProjectSlug"], message: "A project cannot depend on itself." });
    }
    const deadline = new Date(v.deadline).getTime();
    const now = Date.now();
    if (deadline < now + MIN_DEADLINE_MINUTES * 60_000 || deadline > now + MAX_DEADLINE_DAYS * 86_400_000) {
      ctx.addIssue({ code: "custom", path: ["deadline"], message: `Deadline must be between ${MIN_DEADLINE_MINUTES} minutes and ${MAX_DEADLINE_DAYS} days from now.` });
    }
  });
export type CreateCommitmentInput = z.infer<typeof createCommitmentSchema>;

export const submissionSchema = z
  .object({
    commitmentId: z.string().cuid(),
    prReference: z
      .string()
      .trim()
      .max(200)
      .refine(isAllowedPrReference, "Use a GitHub pull request URL, a GitLab merge request URL, or a simulated reference like SIM-PR-42."),
    description: plainText(20, 2000),
  })
  .strict();

export const rejectSchema = z.object({ reason: plainText(5, 500) }).strict();

export const ACTIONS = [
  "approveToken",
  "createCommitment",
  "fundCommitment",
  "approveSubmission",
  "execute",
  "activateDependent",
  "refund",
] as const;
export type ActionName = (typeof ACTIONS)[number];

export const txPrepareSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approveToken"), commitmentId: z.string().cuid() }).strict(),
  z.object({ action: z.literal("createCommitment"), commitmentId: z.string().cuid() }).strict(),
  z.object({ action: z.literal("fundCommitment"), commitmentId: z.string().cuid() }).strict(),
  z.object({ action: z.literal("approveSubmission"), submissionId: z.string().cuid() }).strict(),
  z.object({ action: z.literal("execute"), commitmentId: z.string().cuid() }).strict(),
  z.object({ action: z.literal("activateDependent"), commitmentId: z.string().cuid() }).strict(),
  z.object({ action: z.literal("refund"), commitmentId: z.string().cuid() }).strict(),
]);
export type TxPrepareInput = z.infer<typeof txPrepareSchema>;

export const txTrackSchema = z
  .object({
    hash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "Invalid transaction hash."),
    action: z.enum(ACTIONS),
    commitmentId: z.string().cuid().nullable(),
  })
  .strict();

export const publishEventSchema = z
  .object({
    projectSlug: z.enum(PROJECT_SLUGS),
    type: z.enum(EVENT_TRIGGER_TYPES),
    version: z.string().trim().regex(/^v?\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,20})?$/, "Use a semantic version such as 2.4.1."),
    title: plainText(5, 160),
    advisoryId: z
      .string()
      .trim()
      .regex(/^(GHSA(-[23456789cfghjmpqrvwx]{4}){3}|CVE-\d{4}-\d{4,7}|SIM-ADV-\d{1,6})$/, "Use a GHSA ID, a CVE ID or a simulated SIM-ADV-123 reference.")
      .nullable(),
    idempotencyKey: z.string().uuid(),
  })
  .strict();

export const siweVerifySchema = z
  .object({
    message: z.string().min(50).max(2000),
    signature: z.string().regex(/^0x[0-9a-fA-F]{130,}$/).max(20000),
  })
  .strict();

export const demoLoginSchema = z.object({ persona: z.string().regex(/^[a-z0-9-]{2,30}$/) }).strict();
export const probeSchema = z
  .object({ probe: z.enum(["unauthorisedApproval", "replayEvent", "duplicateExecution", "fakeEventAdapter"]) })
  .strict();
