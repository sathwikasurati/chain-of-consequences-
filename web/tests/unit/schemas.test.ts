import { describe, expect, it } from "vitest";
import { createCommitmentSchema, submissionSchema, publishEventSchema } from "@/lib/shared/schemas";
import { displayStatus, isAllowedPrReference, projectKey } from "@/lib/shared/domain";

const base = {
  projectSlug: "project-b", title: "Migration bounty", triggerType: "CRITICAL_RELEASE", sourceProjectSlug: "library-a", parentCommitmentId: null,
  conditionText: "Maintainer approves the migration.", actionText: "Pay the approved contributor.", recipientRule: "Approved contributor",
  maintainerAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", amount: "100", deadline: new Date(Date.now() + 86_400_000).toISOString(),
};

describe("commitment validation", () => {
  it("accepts a valid commitment", () => expect(createCommitmentSchema.safeParse(base).success).toBe(true));
  it("rejects unknown fields (mass assignment)", () => expect(createCommitmentSchema.safeParse({ ...base, status: "EXECUTED" }).success).toBe(false));
  it("rejects bad amounts", () => {
    for (const amount of ["0", "-1", "1e5", "abc", "1000001", "0.0000001"]) expect(createCommitmentSchema.safeParse({ ...base, amount }).success).toBe(false);
  });
  it("rejects deadlines too soon or too far", () => {
    expect(createCommitmentSchema.safeParse({ ...base, deadline: new Date(Date.now() + 60_000).toISOString() }).success).toBe(false);
    expect(createCommitmentSchema.safeParse({ ...base, deadline: new Date(Date.now() + 400 * 86_400_000).toISOString() }).success).toBe(false);
  });
  it("rejects self-dependency and inconsistent dependent commitments", () => {
    expect(createCommitmentSchema.safeParse({ ...base, sourceProjectSlug: "project-b" }).success).toBe(false);
    expect(createCommitmentSchema.safeParse({ ...base, triggerType: "COMMITMENT_EXECUTED" }).success).toBe(false);
  });
  it("rejects invalid addresses and control characters", () => {
    expect(createCommitmentSchema.safeParse({ ...base, maintainerAddress: "0x123" }).success).toBe(false);
    expect(createCommitmentSchema.safeParse({ ...base, title: "Bad\u0000title" }).success).toBe(false);
  });
});

describe("pull request references", () => {
  it("accepts GitHub, GitLab and simulated references", () => {
    expect(isAllowedPrReference("https://github.com/org/repo/pull/12")).toBe(true);
    expect(isAllowedPrReference("https://gitlab.com/group/proj/-/merge_requests/3")).toBe(true);
    expect(isAllowedPrReference("SIM-PR-42")).toBe(true);
  });
  it("rejects anything else, including internal and script URLs", () => {
    for (const v of ["javascript:alert(1)", "http://github.com/a/b/pull/1", "https://github.com.evil.io/a/b/pull/1", "https://169.254.169.254/", "https://github.com/a/b/pull/1?x=1", "file:///etc/passwd"]) {
      expect(isAllowedPrReference(v)).toBe(false);
    }
    expect(submissionSchema.safeParse({ commitmentId: "ckx0000000000000000000000", prReference: "javascript:alert(1)", description: "x".repeat(30) }).success).toBe(false);
  });
});

describe("event and domain helpers", () => {
  it("validates versions and advisory IDs", () => {
    const ev = { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: "2.4.1", title: "A fix", advisoryId: "SIM-ADV-1", idempotencyKey: crypto.randomUUID() };
    expect(publishEventSchema.safeParse(ev).success).toBe(true);
    expect(publishEventSchema.safeParse({ ...ev, version: "latest" }).success).toBe(false);
    expect(publishEventSchema.safeParse({ ...ev, advisoryId: "<b>" }).success).toBe(false);
  });
  it("derives Expired from the deadline", () => {
    const past = new Date(Date.now() - 1000);
    expect(displayStatus("ACTIVE", past)).toBe("EXPIRED");
    expect(displayStatus("EXECUTED", past)).toBe("EXECUTED");
    expect(displayStatus(null, past)).toBe("PENDING");
  });
  it("derives stable project keys", () => {
    expect(projectKey("library-a")).toMatch(/^0x[0-9a-f]{64}$/);
    expect(projectKey("library-a")).not.toBe(projectKey("project-b"));
  });
});
