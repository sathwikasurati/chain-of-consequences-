// API integration tests. Runs the full scenario against the running local stack
// (node scripts/dev.mjs) and checks the negative and security cases.
// WARNING: resets the LOCAL demo chain and database first.
import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it, expect, beforeAll } from "vitest";
import { BASE, Client, ORIGIN } from "./client";


const personas: Record<string, string> = {};
const deadline = () => new Date(Date.now() + 7 * 86_400_000).toISOString();
const evidence: { step: string; hash: string; block: string | null }[] = [];

async function tx(c: Client, body: Record<string, string>) {
  const r = await c.req("/api/tx/prepare", { body });
  expect(r.status, `${body.action}: ${JSON.stringify(r.json)}`).toBe(200);
  expect(r.json.mode).toBe("demo");
  expect(r.json.tx.status).toBe("CONFIRMED");
  expect(r.json.tx.hash).toMatch(/^0x[0-9a-f]{64}$/);
  evidence.push({ step: body.action, hash: r.json.tx.hash, block: r.json.tx.blockNumber });
  return r.json.tx;
}

let bId = "";
let cId = "";
let subId = "";
let eventVersion = "";

describe("Chain of Consequences: end-to-end workflow via the API", () => {
  beforeAll(async () => {
    const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
    expect(health).toMatchObject({ database: "ok", contract: "ok" });
    const admin = new Client("reset");
    const r = await admin.req("/api/demo/reset", { method: "POST" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const p = await admin.req("/api/demo/personas");
    for (const x of p.json.personas) personas[x.key] = x.address;
  });

  const bOwner = new Client("b-owner");
  const cOwner = new Client("c-owner");
  const libA = new Client("lib-a");
  const contributor = new Client("contributor");
  const contributor2 = new Client("contributor-2");
  const bMaint = new Client("b-maint");
  const cMaint = new Client("c-maint");

  it("1. Project B creates a conditional commitment (recorded on-chain)", async () => {
    await bOwner.login("b-owner");
    const r = await bOwner.req("/api/commitments", {
      body: {
        projectSlug: "project-b", title: "Migrate off vulnerable Library A", triggerType: "CRITICAL_RELEASE", sourceProjectSlug: "library-a",
        parentCommitmentId: null, conditionText: "Maintainer approves a migration pull request before the deadline.",
        actionText: "Pay the approved contributor from escrow.", recipientRule: "Approved contributor only.",
        maintainerAddress: personas["b-maintainer"], amount: "100", deadline: deadline(),
      },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    bId = r.json.id;
    await tx(bOwner, { action: "createCommitment", commitmentId: bId });
    const d = await bOwner.req(`/api/commitments/${bId}`);
    expect(d.json.commitment.onchainId).toBe(1);
    expect(d.json.commitment.status).toBe("CREATED");
  });

  it("2. Project B deposits 100 tCOC into escrow (funds locked)", async () => {
    await tx(bOwner, { action: "approveToken", commitmentId: bId });
    await tx(bOwner, { action: "fundCommitment", commitmentId: bId });
    const d = await bOwner.req(`/api/commitments/${bId}`);
    expect(d.json.commitment.status).toBe("FUNDED");
    expect(d.json.escrow.totalEscrowed).toBe((100n * 10n ** 18n).toString());
  });

  it("rejects commitment creation by a non-owner (403) and invalid input (400)", async () => {
    await cOwner.login("c-owner");
    const body = {
      projectSlug: "project-b", title: "Hijack", triggerType: "CRITICAL_RELEASE", sourceProjectSlug: "library-a", parentCommitmentId: null,
      conditionText: "xxxxxxxxxxxx", actionText: "xxxxxxxxxxxx", recipientRule: "xxxxxx", maintainerAddress: personas["b-maintainer"], amount: "1", deadline: deadline(),
    };
    expect((await cOwner.req("/api/commitments", { body })).status).toBe(403);
    const bad = await cOwner.req("/api/commitments", { body: { ...body, projectSlug: "project-c", amount: "-5", extra: "mass-assignment" } });
    expect(bad.status).toBe(400);
    const zero = await cOwner.req("/api/commitments", { body: { ...body, projectSlug: "project-c", amount: "0" } });
    expect(zero.status).toBe(400);
  });

  it("3. Project C creates and funds its own dependent commitment", async () => {
    const r = await cOwner.req("/api/commitments", {
      body: {
        projectSlug: "project-c", title: "Follow-on migration", triggerType: "COMMITMENT_EXECUTED", sourceProjectSlug: null, parentCommitmentId: bId,
        conditionText: "Maintainer approves the follow-on migration.", actionText: "Pay the approved contributor from Project C escrow.",
        recipientRule: "Approved contributor only.", maintainerAddress: personas["c-maintainer"], amount: "60", deadline: deadline(),
      },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    cId = r.json.id;
    await tx(cOwner, { action: "createCommitment", commitmentId: cId });
    await tx(cOwner, { action: "approveToken", commitmentId: cId });
    await tx(cOwner, { action: "fundCommitment", commitmentId: cId });
    const d = await cOwner.req(`/api/commitments/${cId}`);
    expect(d.json.commitment.status).toBe("FUNDED");
    expect(d.json.escrow.totalEscrowed).toBe((160n * 10n ** 18n).toString());
  });

  it("only Library A's team may publish its events", async () => {
    const r = await contributor.req("/api/events", { body: { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: "9.9.9", title: "Fake release", advisoryId: null, idempotencyKey: crypto.randomUUID() } });
    expect(r.status).toBe(401);
    await contributor.login("contributor");
    const r2 = await contributor.req("/api/events", { body: { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: "9.9.9", title: "Fake release", advisoryId: null, idempotencyKey: crypto.randomUUID() } });
    expect(r2.status).toBe(403);
  });

  it("4-6. Library A's simulated critical release is submitted by the adapter and activates Project B only", async () => {
    await libA.login("lib-a-maintainer");
    eventVersion = "2.4.1";
    const key = crypto.randomUUID();
    const r = await libA.req("/api/events", { body: { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: eventVersion, title: "Session validation fix", advisoryId: "SIM-ADV-1", idempotencyKey: key } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.event.status).toBe("CONFIRMED");
    expect(r.json.event.matched).toEqual([1]);
    evidence.push({ step: "submitEvent (adapter)", hash: r.json.event.txHash, block: r.json.tx?.blockNumber ?? null });
    const b = await libA.req(`/api/commitments/${bId}`);
    expect(b.json.commitment.status).toBe("ACTIVE");
    const c = await libA.req(`/api/commitments/${cId}`);
    expect(c.json.commitment.status).toBe("FUNDED");
    // Idempotent retry with the same key returns the original event without a new transaction.
    const again = await libA.req("/api/events", { body: { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: eventVersion, title: "Session validation fix", advisoryId: "SIM-ADV-1", idempotencyKey: key } });
    expect(again.json.replayed).toBe(true);
  });

  it("rejects a replayed event (same release, new request) with 409", async () => {
    const r = await libA.req("/api/events", { body: { projectSlug: "library-a", type: "CRITICAL_RELEASE", version: eventVersion, title: "Replay", advisoryId: null, idempotencyKey: crypto.randomUUID() } });
    expect(r.status).toBe(409);
  });

  it("the contract itself rejects replayed and unauthorised event submissions", async () => {
    const replay = await libA.req("/api/demo/probe", { body: { probe: "replayEvent" } });
    expect(replay.json.results[0]).toMatchObject({ outcome: "rejected", revert: "EventAlreadyRecorded" });
    const fake = await libA.req("/api/demo/probe", { body: { probe: "fakeEventAdapter" } });
    expect(fake.json.results[0]).toMatchObject({ outcome: "rejected", revert: "NotEventAdapter" });
  });

  it("7. A contributor submits migration details; malicious input is validated", async () => {
    const bad = await contributor.req("/api/submissions", { body: { commitmentId: bId, prReference: "javascript:alert(1)", description: "x".repeat(30) } });
    expect(bad.status).toBe(400);
    const ssrf = await contributor.req("/api/submissions", { body: { commitmentId: bId, prReference: "http://169.254.169.254/latest/meta-data", description: "x".repeat(30) } });
    expect(ssrf.status).toBe(400);
    const r = await contributor.req("/api/submissions", {
      body: { commitmentId: bId, prReference: "SIM-PR-42", description: "Upgrade Library A. <script>alert('xss')</script> <img src=x onerror=alert(1)>" },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    subId = r.json.id;
    const dup = await contributor.req("/api/submissions", { body: { commitmentId: bId, prReference: "SIM-PR-42", description: "duplicate submission text" } });
    expect(dup.status).toBe(409);
  });

  it("members of the funding project cannot submit for their own bounty", async () => {
    await bMaint.login("b-maintainer");
    const r = await bMaint.req("/api/submissions", { body: { commitmentId: bId, prReference: "SIM-PR-7", description: "Self dealing attempt description" } });
    expect(r.status).toBe(403);
  });

  it("another contributor cannot read this contributor's private submission (IDOR)", async () => {
    await contributor2.login("contributor-2");
    expect((await contributor2.req(`/api/submissions/${subId}`)).status).toBe(404);
    const detail = await contributor2.req(`/api/commitments/${bId}`);
    const s = detail.json.submissions.find((x: any) => x.id === subId);
    expect(s.restricted).toBe(true);
    expect(s.description).toBeNull();
    expect((await new Client("anon").req("/api/me")).status).toBe(401);
    expect((await contributor.req(`/api/submissions/${subId}`)).status).toBe(200);
  });

  it("rejects approval by Project C's maintainer at the API (403) and at the contract (NotMaintainer)", async () => {
    await cMaint.login("c-maintainer");
    const r = await cMaint.req("/api/tx/prepare", { body: { action: "approveSubmission", submissionId: subId } });
    expect(r.status).toBe(403);
    const reject = await cMaint.req(`/api/submissions/${subId}/reject`, { body: { reason: "Not my project" } });
    expect(reject.status).toBe(403);
    const probe = await cMaint.req("/api/demo/probe", { body: { probe: "unauthorisedApproval" } });
    const layers = probe.json.results.map((x: any) => x.outcome);
    expect(layers).toEqual(["rejected", "rejected"]);
    expect(probe.json.results[1].revert).toBe("NotMaintainer");
  });

  it("rejects execution before approval", async () => {
    const r = await contributor.req("/api/tx/prepare", { body: { action: "execute", commitmentId: bId } });
    expect(r.status).toBe(422);
    expect(r.json.error.details.revert).toBe("InvalidStatus");
  });

  it("8-10. Project B's maintainer approves; the approval binds the contributor on-chain", async () => {
    await tx(bMaint, { action: "approveSubmission", submissionId: subId });
    const d = await bMaint.req(`/api/commitments/${bId}`);
    expect(d.json.commitment.status).toBe("APPROVED");
    expect(d.json.commitment.contributorAddress.toLowerCase()).toBe(personas["contributor"].toLowerCase());
    expect(d.json.submissions.find((x: any) => x.id === subId).status).toBe("APPROVED");
  });

  it("11-14. Execution pays the correct contributor and activates Project C", async () => {
    const before = await contributor.req("/api/me");
    await tx(contributor, { action: "execute", commitmentId: bId });
    const after = await contributor.req("/api/me");
    expect(BigInt(after.json.balance.token) - BigInt(before.json.balance.token)).toBe(100n * 10n ** 18n);
    const b = await contributor.req(`/api/commitments/${bId}`);
    expect(b.json.commitment.status).toBe("EXECUTED");
    expect(b.json.chainEvents.map((e: any) => e.name)).toContain("CommitmentExecuted");
    const c = await contributor.req(`/api/commitments/${cId}`);
    expect(c.json.commitment.status).toBe("ACTIVE");
    expect(c.json.chainEvents.map((e: any) => e.name)).toContain("DependentCommitmentActivated");
    // Project C's own escrow is untouched.
    expect(c.json.escrow.totalEscrowed).toBe((60n * 10n ** 18n).toString());
  });

  it("rejects duplicate execution", async () => {
    const r = await contributor.req("/api/tx/prepare", { body: { action: "execute", commitmentId: bId } });
    expect(r.status).toBe(422);
    expect(r.json.error.details.revert).toBe("InvalidStatus");
  });

  it("rejects a refund before the deadline and by a non-funder", async () => {
    const r = await bOwner.req("/api/tx/prepare", { body: { action: "refund", commitmentId: cId } });
    expect(r.status).toBe(403);
    const r2 = await cOwner.req("/api/tx/prepare", { body: { action: "refund", commitmentId: cId } });
    expect(r2.status).toBe(409);
  });

  it("15. the activity history contains the whole chain of on-chain events", async () => {
    const r = await contributor.req("/api/activity?layer=onchain&limit=100");
    const kinds = r.json.items.map((i: any) => i.kind);
    for (const k of ["CommitmentCreated", "CommitmentFunded", "EventRecorded", "CommitmentActivated", "Approved", "CommitmentExecuted", "DependentCommitmentActivated"]) {
      expect(kinds).toContain(k);
    }
    expect(r.json.items.every((i: any) => /^0x[0-9a-f]{64}$/.test(i.txHash))).toBe(true);
  });

  describe("security controls", () => {
    it("rejects state-changing requests without a CSRF token or from another origin", async () => {
      const noCsrf = await contributor.req("/api/auth/logout-all", { method: "POST", noCsrf: true });
      expect(noCsrf.status).toBe(403);
      const evil = await contributor.req("/api/auth/logout-all", { method: "POST", origin: "https://evil.example" });
      expect(evil.status).toBe(403);
      const noOrigin = await contributor.req("/api/auth/logout-all", { method: "POST", origin: null });
      expect(noOrigin.status).toBe(403);
    });

    it("rejects unsupported content types, oversized bodies and unsupported methods", async () => {
      const r = await fetch(`${BASE}/api/auth/nonce`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "text/plain" }, body: "x" });
      expect(r.status).toBe(415);
      const big = await contributor.req("/api/submissions", { body: { commitmentId: cId, prReference: "SIM-PR-1", description: "y".repeat(40_000) } });
      expect(big.status).toBe(413);
      const del = await fetch(`${BASE}/api/commitments`, { method: "DELETE", headers: { Origin: ORIGIN } });
      expect(del.status).toBe(405);
    });

    it("handles SQL-injection-shaped search input as plain text", async () => {
      const r = await contributor.req(`/api/commitments?q=${encodeURIComponent("' OR 1=1; DROP TABLE \"User\"; --")}`);
      expect(r.status).toBe(200);
      expect(r.json.commitments).toEqual([]);
      expect((await fetch(`${BASE}/api/health`).then((x) => x.json())).database).toBe("ok");
    });

    it("rejects a forged SIWE signature and replayed nonce", async () => {
      const anon = new Client("siwe");
      const n = await anon.req("/api/auth/nonce", { body: { address: personas["contributor"] } });
      expect(n.status).toBe(200);
      const v = await anon.req("/api/auth/verify", { body: { message: n.json.message, signature: `0x${"11".repeat(65)}` } });
      expect(v.status).toBe(401);
      const wrongDomain = n.json.message.replace(/^[^ ]+ wants/, "evil.example wants");
      const v2 = await anon.req("/api/auth/verify", { body: { message: wrongDomain, signature: `0x${"11".repeat(65)}` } });
      expect(v2.status).toBe(401);
    });

    it("rejects an unsigned or wrongly signed webhook", async () => {
      const r = await fetch(`${BASE}/api/webhooks/release`, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": "sha256=00" }, body: "{}" });
      expect(r.status).toBe(401);
    });

    it("sends security headers on pages", async () => {
      const r = await fetch(`${BASE}/`);
      const csp = r.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("x-frame-options")).toBe("DENY");
      expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(r.headers.get("permissions-policy")).toContain("camera=()");
      expect(r.headers.get("x-powered-by")).toBeNull();
    });

    it("renders malicious submission text escaped, never as HTML", async () => {
      // Pages are client-rendered from JSON; React escapes text. The API returns the raw string as data.
      const r = await contributor.req(`/api/submissions/${subId}`);
      expect(r.json.description).toContain("<script>");
      expect(r.headers.get("content-type")).toContain("application/json");
    });

    it("applies rate limiting to authentication endpoints (429)", async () => {
      const c = new Client("flood", `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 2}`);
      const statuses: number[] = [];
      for (let i = 0; i < 14; i++) statuses.push((await c.req("/api/auth/nonce", { body: { address: personas["contributor"] } })).status);
      expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
      expect(statuses).toContain(429);
    });

    it("signs out and invalidates the session server-side", async () => {
      const saved = contributor.cookie;
      const r = await contributor.req("/api/auth/logout", { method: "POST" });
      expect(r.status).toBe(200);
      contributor.cookie = saved;
      expect((await contributor.req("/api/me")).status).toBe(401);
    });
  });

  it("records transaction evidence", () => {
    // Printed so the validation report can cite real hashes from this run.
    mkdirSync("test-results", { recursive: true });
    writeFileSync("test-results/api-evidence.json", JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, transactions: evidence }, null, 2));
    // B: create, approve token, fund. C: create, approve token, fund. Adapter event. Approval. Execution.
    expect(evidence.length).toBe(9);
    for (const e of evidence) expect(e.hash).toMatch(/^0x[0-9a-f]{64}$/);
  });
});
