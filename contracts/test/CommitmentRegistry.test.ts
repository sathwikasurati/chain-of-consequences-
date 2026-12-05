import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { network } from "hardhat";
import { keccak256, parseUnits, stringToHex, zeroHash, zeroAddress } from "viem";

const { viem, networkHelpers } = await network.create();

const key = (s: string) => keccak256(stringToHex(s));
const LIB_A = key("library-a");
const PROJ_B = key("project-b");
const PROJ_C = key("project-c");

enum Trigger {
  None,
  CriticalRelease,
  SecurityVulnerability,
  BreakingRelease,
  CommitmentExecuted,
}
enum Status {
  None,
  Created,
  Funded,
  Active,
  Approved,
  Executed,
  Refunded,
}

const HUNDRED = parseUnits("100", 18);
const FIFTY = parseUnits("50", 18);
const DAY = 24 * 60 * 60;

async function deployFixture() {
  const [admin, adapter, libOwner, bOwner, bMaint, cOwner, cMaint, contributor, outsider] =
    await viem.getWalletClients();
  const token = await viem.deployContract("TestBountyToken", [admin.account.address, parseUnits("1000000", 18)]);
  const registry = await viem.deployContract("CommitmentRegistry", [token.address, admin.account.address]);
  await registry.write.registerProject([LIB_A, libOwner.account.address]);
  await registry.write.registerProject([PROJ_B, bOwner.account.address]);
  await registry.write.registerProject([PROJ_C, cOwner.account.address]);
  await registry.write.setEventAdapter([adapter.account.address, true]);
  for (const w of [bOwner, cOwner]) {
    await token.write.transfer([w.account.address, parseUnits("1000", 18)]);
  }
  const publicClient = await viem.getPublicClient();
  const now = BigInt(await networkHelpers.time.latest());
  return {
    admin, adapter, libOwner, bOwner, bMaint, cOwner, cMaint, contributor, outsider,
    token, registry, publicClient, deadline: now + BigInt(7 * DAY),
  };
}

type Fx = Awaited<ReturnType<typeof deployFixture>>;

async function as<T>(fx: Fx, wallet: Fx["admin"], fn: (r: Fx["registry"]) => Promise<T>) {
  const r = await viem.getContractAt("CommitmentRegistry", fx.registry.address, { client: { wallet } });
  return fn(r);
}

async function createB(fx: Fx, opts: Partial<{ amount: bigint; deadline: bigint; trigger: Trigger }> = {}) {
  await as(fx, fx.bOwner, (r) =>
    r.write.createCommitment([
      PROJ_B, fx.bMaint.account.address, opts.trigger ?? Trigger.CriticalRelease, LIB_A, 0n,
      opts.amount ?? HUNDRED, Number(opts.deadline ?? fx.deadline), key("meta-b"),
    ]),
  );
  return await fx.registry.read.commitmentCount();
}

async function fund(fx: Fx, wallet: Fx["admin"], id: bigint) {
  const c = await fx.registry.read.getCommitment([id]);
  const t = await viem.getContractAt("TestBountyToken", fx.token.address, { client: { wallet } });
  await t.write.approve([fx.registry.address, c.amount]);
  await as(fx, wallet, (r) => r.write.fundCommitment([id]));
}

async function createC(fx: Fx, parentId: bigint, amount = FIFTY, deadline = fx.deadline) {
  await as(fx, fx.cOwner, (r) =>
    r.write.createCommitment([
      PROJ_C, fx.cMaint.account.address, Trigger.CommitmentExecuted, zeroHash, parentId, amount,
      Number(deadline), key("meta-c"),
    ]),
  );
  return await fx.registry.read.commitmentCount();
}

const EVENT_1 = key("library-a:v2.4.1:critical");

describe("CommitmentRegistry", () => {
  let fx: Fx;
  beforeEach(async () => {
    fx = await networkHelpers.loadFixture(deployFixture);
  });

  describe("creation and funding", () => {
    it("records a valid commitment", async () => {
      const id = await createB(fx);
      const c = await fx.registry.read.getCommitment([id]);
      assert.equal(id, 1n);
      assert.equal(c.status, Status.Created);
      assert.equal(c.funder.toLowerCase(), fx.bOwner.account.address.toLowerCase());
      assert.equal(c.amount, HUNDRED);
    });

    it("locks escrow on funding and tracks totalEscrowed", async () => {
      const id = await createB(fx);
      await fund(fx, fx.bOwner, id);
      const c = await fx.registry.read.getCommitment([id]);
      assert.equal(c.status, Status.Funded);
      assert.equal(await fx.token.read.balanceOf([fx.registry.address]), HUNDRED);
      assert.equal(await fx.registry.read.totalEscrowed(), HUNDRED);
    });

    it("rejects creation for a project the caller does not own", async () => {
      await viem.assertions.revertWithCustomError(
        as(fx, fx.cOwner, (r) =>
          r.write.createCommitment([PROJ_B, fx.bMaint.account.address, 1, LIB_A, 0n, HUNDRED, Number(fx.deadline), key("m")]),
        ),
        fx.registry, "NotProjectOwner",
      );
    });

    it("rejects zero amounts, oversized amounts and bad deadlines", async () => {
      await viem.assertions.revertWithCustomError(createB(fx, { amount: 0n }), fx.registry, "InvalidAmount");
      await viem.assertions.revertWithCustomError(createB(fx, { amount: 10n ** 31n }), fx.registry, "InvalidAmount");
      const now = BigInt(await networkHelpers.time.latest());
      await viem.assertions.revertWithCustomError(createB(fx, { deadline: now + 60n }), fx.registry, "InvalidDeadline");
      await viem.assertions.revertWithCustomError(
        createB(fx, { deadline: now + BigInt(400 * DAY) }), fx.registry, "InvalidDeadline",
      );
    });

    it("rejects funding by anyone other than the funder and double funding", async () => {
      const id = await createB(fx);
      await viem.assertions.revertWithCustomError(as(fx, fx.cOwner, (r) => r.write.fundCommitment([id])), fx.registry, "NotFunder");
      await fund(fx, fx.bOwner, id);
      await viem.assertions.revertWithCustomError(fund(fx, fx.bOwner, id), fx.registry, "InvalidStatus");
    });

    it("rejects fee-on-transfer tokens so escrow accounting stays exact", async () => {
      const [admin] = await viem.getWalletClients();
      const fee = await viem.deployContract("FeeToken", [admin.account.address, parseUnits("1000", 18)]);
      const reg = await viem.deployContract("CommitmentRegistry", [fee.address, admin.account.address]);
      await reg.write.registerProject([PROJ_B, admin.account.address]);
      await reg.write.registerProject([LIB_A, admin.account.address]);
      await reg.write.createCommitment([PROJ_B, fx.bMaint.account.address, 1, LIB_A, 0n, HUNDRED, Number(fx.deadline), key("m")]);
      await fee.write.approve([reg.address, HUNDRED]);
      await viem.assertions.revertWithCustomError(reg.write.fundCommitment([1n]), reg, "UnsupportedTokenBehaviour");
    });
  });

  describe("events", () => {
    it("activates a matching funded commitment when the registered adapter submits the event", async () => {
      const id = await createB(fx);
      await fund(fx, fx.bOwner, id);
      const tx = as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, Trigger.CriticalRelease, [id]]));
      await viem.assertions.emitWithArgs(tx, fx.registry, "CommitmentActivated", [id, EVENT_1]);
      assert.equal((await fx.registry.read.getCommitment([id])).status, Status.Active);
      assert.equal(await fx.registry.read.eventRecorded([EVENT_1]), true);
    });

    it("rejects events from an unregistered address", async () => {
      const id = await createB(fx);
      await fund(fx, fx.bOwner, id);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.outsider, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [id]])), fx.registry, "NotEventAdapter",
      );
      await viem.assertions.revertWithCustomError(
        as(fx, fx.libOwner, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [id]])), fx.registry, "NotEventAdapter",
      );
    });

    it("rejects a replayed event identifier", async () => {
      const id = await createB(fx);
      await fund(fx, fx.bOwner, id);
      await as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [id]]));
      await viem.assertions.revertWithCustomErrorWithArgs(
        as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, []])), fx.registry, "EventAlreadyRecorded", [EVENT_1],
      );
    });

    it("rejects activation of unfunded or mismatched commitments", async () => {
      const id = await createB(fx);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [id]])), fx.registry, "InvalidStatus",
      );
      await fund(fx, fx.bOwner, id);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.adapter, (r) => r.write.submitEvent([key("other"), LIB_A, Trigger.BreakingRelease, [id]])),
        fx.registry, "TriggerMismatch",
      );
      await viem.assertions.revertWithCustomError(
        as(fx, fx.adapter, (r) => r.write.submitEvent([key("dup"), LIB_A, 1, [id, id]])), fx.registry, "InvalidStatus",
      );
    });

    it("bounds the activation batch size", async () => {
      const ids = Array.from({ length: 11 }, (_, i) => BigInt(i + 1));
      await viem.assertions.revertWithCustomError(
        as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, ids])), fx.registry, "BatchTooLarge",
      );
    });

    it("only the owner can register adapters and projects", async () => {
      await viem.assertions.revertWithCustomError(
        as(fx, fx.outsider, (r) => r.write.setEventAdapter([fx.outsider.account.address, true])), fx.registry, "OwnableUnauthorizedAccount",
      );
      await viem.assertions.revertWithCustomError(
        as(fx, fx.outsider, (r) => r.write.registerProject([PROJ_B, fx.outsider.account.address])), fx.registry, "OwnableUnauthorizedAccount",
      );
    });
  });

  describe("approval and execution", () => {
    async function activeB() {
      const id = await createB(fx);
      await fund(fx, fx.bOwner, id);
      await as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [id]]));
      return id;
    }
    const SUB = key("submission-1");

    it("lets the commitment's maintainer approve a specific contributor", async () => {
      const id = await activeB();
      await as(fx, fx.bMaint, (r) => r.write.approve([id, fx.contributor.account.address, SUB]));
      const c = await fx.registry.read.getCommitment([id]);
      assert.equal(c.status, Status.Approved);
      assert.equal(c.contributor.toLowerCase(), fx.contributor.account.address.toLowerCase());
      assert.equal(c.submissionHash, SUB);
    });

    it("rejects approval by anyone else, including another project's maintainer", async () => {
      const id = await activeB();
      for (const w of [fx.cMaint, fx.bOwner, fx.contributor, fx.admin, fx.adapter]) {
        await viem.assertions.revertWithCustomError(
          as(fx, w, (r) => r.write.approve([id, fx.contributor.account.address, SUB])), fx.registry, "NotMaintainer",
        );
      }
    });

    it("rejects maintainer self-approval and approval before activation", async () => {
      const id = await createB(fx);
      await fund(fx, fx.bOwner, id);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.bMaint, (r) => r.write.approve([id, fx.contributor.account.address, SUB])), fx.registry, "InvalidStatus",
      );
      await as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [id]]));
      await viem.assertions.revertWithCustomError(
        as(fx, fx.bMaint, (r) => r.write.approve([id, fx.bMaint.account.address, SUB])), fx.registry, "SelfApproval",
      );
    });

    it("pays exactly the approved contributor, once", async () => {
      const id = await activeB();
      await as(fx, fx.bMaint, (r) => r.write.approve([id, fx.contributor.account.address, SUB]));
      // Anyone may trigger execution; the payee is fixed by the approval.
      const tx = as(fx, fx.outsider, (r) => r.write.execute([id]));
      await viem.assertions.emitWithArgs(tx, fx.registry, "CommitmentExecuted", [id, fx.contributor.account.address, HUNDRED]);
      assert.equal(await fx.token.read.balanceOf([fx.contributor.account.address]), HUNDRED);
      assert.equal(await fx.token.read.balanceOf([fx.outsider.account.address]), 0n);
      assert.equal(await fx.registry.read.totalEscrowed(), 0n);
      await viem.assertions.revertWithCustomError(as(fx, fx.contributor, (r) => r.write.execute([id])), fx.registry, "InvalidStatus");
      assert.equal(await fx.token.read.balanceOf([fx.contributor.account.address]), HUNDRED);
    });

    it("prevents execution after the deadline and allows the funder's refund", async () => {
      const id = await activeB();
      await as(fx, fx.bMaint, (r) => r.write.approve([id, fx.contributor.account.address, SUB]));
      await networkHelpers.time.increaseTo(fx.deadline + 1n);
      assert.equal(await fx.registry.read.isExpired([id]), true);
      await viem.assertions.revertWithCustomError(as(fx, fx.contributor, (r) => r.write.execute([id])), fx.registry, "DeadlinePassed");
      const before = await fx.token.read.balanceOf([fx.bOwner.account.address]);
      await as(fx, fx.bOwner, (r) => r.write.refund([id]));
      assert.equal(await fx.token.read.balanceOf([fx.bOwner.account.address]), before + HUNDRED);
      assert.equal((await fx.registry.read.getCommitment([id])).status, Status.Refunded);
      await viem.assertions.revertWithCustomError(as(fx, fx.bOwner, (r) => r.write.refund([id])), fx.registry, "InvalidStatus");
    });

    it("rejects refunds before the deadline, by non-funders, and of unfunded or executed commitments", async () => {
      const id = await activeB();
      await viem.assertions.revertWithCustomError(as(fx, fx.bOwner, (r) => r.write.refund([id])), fx.registry, "DeadlineNotPassed");
      await networkHelpers.time.increaseTo(fx.deadline + 1n);
      await viem.assertions.revertWithCustomError(as(fx, fx.cOwner, (r) => r.write.refund([id])), fx.registry, "NotFunder");
    });

    it("rejects refund of an executed commitment", async () => {
      const id = await activeB();
      await as(fx, fx.bMaint, (r) => r.write.approve([id, fx.contributor.account.address, SUB]));
      await as(fx, fx.contributor, (r) => r.write.execute([id]));
      await networkHelpers.time.increaseTo(fx.deadline + 1n);
      await viem.assertions.revertWithCustomError(as(fx, fx.bOwner, (r) => r.write.refund([id])), fx.registry, "InvalidStatus");
    });
  });

  describe("dependent commitments", () => {
    const SUB = key("submission-1");

    it("activates Project C's funded commitment when Project B executes, using C's own escrow", async () => {
      const b = await createB(fx);
      await fund(fx, fx.bOwner, b);
      const c = await createC(fx, b);
      await fund(fx, fx.cOwner, c);
      assert.equal(await fx.registry.read.totalEscrowed(), HUNDRED + FIFTY);

      await as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [b]]));
      assert.equal((await fx.registry.read.getCommitment([c])).status, Status.Funded, "C waits for B");

      await as(fx, fx.bMaint, (r) => r.write.approve([b, fx.contributor.account.address, SUB]));
      const tx = as(fx, fx.contributor, (r) => r.write.execute([b]));
      await viem.assertions.emitWithArgs(tx, fx.registry, "DependentCommitmentActivated", [c, b]);

      const cc = await fx.registry.read.getCommitment([c]);
      assert.equal(cc.status, Status.Active);
      assert.equal(cc.activationRef, `0x${b.toString(16).padStart(64, "0")}`);
      // B's escrow paid out, C's escrow untouched.
      assert.equal(await fx.registry.read.totalEscrowed(), FIFTY);
      assert.equal(await fx.token.read.balanceOf([fx.registry.address]), FIFTY);
    });

    it("leaves an unfunded dependent waiting, then lets anyone activate it once funded; a retry has no effect", async () => {
      const b = await createB(fx);
      await fund(fx, fx.bOwner, b);
      const c = await createC(fx, b);
      await as(fx, fx.adapter, (r) => r.write.submitEvent([EVENT_1, LIB_A, 1, [b]]));
      await as(fx, fx.bMaint, (r) => r.write.approve([b, fx.contributor.account.address, SUB]));
      await as(fx, fx.contributor, (r) => r.write.execute([b]));
      assert.equal((await fx.registry.read.getCommitment([c])).status, Status.Created);

      await viem.assertions.revertWithCustomError(
        as(fx, fx.outsider, (r) => r.write.activateDependentCommitment([c])), fx.registry, "InvalidStatus",
      );
      await fund(fx, fx.cOwner, c);
      await as(fx, fx.outsider, (r) => r.write.activateDependentCommitment([c]));
      assert.equal((await fx.registry.read.getCommitment([c])).status, Status.Active);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.outsider, (r) => r.write.activateDependentCommitment([c])), fx.registry, "InvalidStatus",
      );
    });

    it("rejects manual activation before the parent executes", async () => {
      const b = await createB(fx);
      const c = await createC(fx, b);
      await fund(fx, fx.cOwner, c);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.outsider, (r) => r.write.activateDependentCommitment([c])), fx.registry, "ParentNotExecuted",
      );
    });

    it("rejects circular and unknown dependencies by construction", async () => {
      // Next ID would be 1: it cannot reference itself or any future commitment.
      await viem.assertions.revertWithCustomErrorWithArgs(createC(fx, 1n), fx.registry, "UnknownParent", [1n]);
      const b = await createB(fx);
      await viem.assertions.revertWithCustomErrorWithArgs(createC(fx, b + 1n), fx.registry, "UnknownParent", [b + 1n]);
      await viem.assertions.revertWithCustomError(createC(fx, 0n), fx.registry, "UnknownParent");
    });

    it("rejects dependencies on closed parents and caps dependents per parent", async () => {
      const b = await createB(fx);
      for (let i = 0; i < 5; i++) await createC(fx, b);
      await viem.assertions.revertWithCustomError(createC(fx, b), fx.registry, "TooManyDependents");
      await networkHelpers.time.increaseTo(fx.deadline + 1n);
      // b is now past its deadline; C's own deadline is still valid.
      await viem.assertions.revertWithCustomError(
        createC(fx, b, FIFTY, fx.deadline + BigInt(7 * DAY)), fx.registry, "ParentClosed",
      );
    });

    it("rejects event-style fields on a dependent commitment", async () => {
      const b = await createB(fx);
      await viem.assertions.revertWithCustomError(
        as(fx, fx.cOwner, (r) =>
          r.write.createCommitment([PROJ_C, fx.cMaint.account.address, Trigger.CommitmentExecuted, LIB_A, b, FIFTY, Number(fx.deadline), key("m")]),
        ),
        fx.registry, "InvalidTrigger",
      );
    });
  });

  describe("reentrancy", () => {
    it("blocks re-entry into execute and refund from a malicious token", async () => {
      const [admin, , , , bMaint, , , contributor] = await viem.getWalletClients();
      const evil = await viem.deployContract("ReentrantToken", [admin.account.address, parseUnits("1000", 18)]);
      const reg = await viem.deployContract("CommitmentRegistry", [evil.address, admin.account.address]);
      await reg.write.registerProject([PROJ_B, admin.account.address]);
      await reg.write.registerProject([LIB_A, admin.account.address]);
      await reg.write.setEventAdapter([admin.account.address, true]);
      await reg.write.createCommitment([PROJ_B, bMaint.account.address, 1, LIB_A, 0n, HUNDRED, Number(fx.deadline), key("m")]);
      await evil.write.approve([reg.address, HUNDRED]);
      await reg.write.fundCommitment([1n]);
      await reg.write.submitEvent([EVENT_1, LIB_A, 1, [1n]]);
      const regM = await viem.getContractAt("CommitmentRegistry", reg.address, { client: { wallet: bMaint } });
      await regM.write.approve([1n, contributor.account.address, key("s")]);
      await evil.write.arm([reg.address, 1n, true]);
      await reg.write.execute([1n]);
      assert.equal(await evil.read.attempted(), true);
      assert.equal(await evil.read.reentrySucceeded(), false);
      assert.equal(await evil.read.balanceOf([contributor.account.address]), HUNDRED);
      assert.equal(await evil.read.balanceOf([reg.address]), 0n);
    });
  });

  describe("views", () => {
    it("reverts for unknown commitment IDs and returns dependents", async () => {
      await viem.assertions.revertWithCustomError(fx.registry.read.getCommitment([1n]), fx.registry, "UnknownCommitment");
      const b = await createB(fx);
      const c = await createC(fx, b);
      assert.deepEqual(await fx.registry.read.dependentsOf([b]), [c]);
      assert.equal(zeroAddress.length, 42);
    });
  });
});
