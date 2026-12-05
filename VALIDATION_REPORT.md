# Validation report

Date of runs: 5 December 2026 (local time, IST). Environment: Windows 11, Node.js 26.12.1, local Hardhat chain (chain id 31337), embedded PostgreSQL 18.7. Every result below comes from a run on this machine; nothing is estimated. Tools that could not run are marked as such.

## Summary

| Area | Result |
| --- | --- |
| Smart contract tests (Hardhat) | **27 / 27 passed** |
| Unit tests (Vitest) | **17 / 17 passed** |
| API integration tests (Vitest, against the running stack) | **35 / 35 passed** (28 workflow and security + 7 wallet) |
| Browser tests (Playwright), development server | **37 / 37 passed** (Chromium 13, Firefox 12, WebKit 12) |
| Browser tests (Playwright), production build | **13 / 13 passed** (Chromium) |
| Persistence after restarting the web server | **Passed** |
| Accessibility (axe, WCAG 2 A/AA, serious + critical) | **0 violations** on 10 pages, all three browsers |
| Responsive layout (360, 768, 1024, 1440 px) | **No horizontal overflow** on 10 pages |
| TypeScript (`tsc --noEmit`) | **0 errors** |
| Production build (`next build`) | **Succeeded** |
| Dependency audit (npm) | root 0, web 0, contracts 12 high from **one** advisory (dev tooling only, no fix available; see below) |
| Secret scan (Gitleaks 8.30.1) | 6 findings: 2 expected local secrets in git-ignored `.env`, 4 false positives |
| Secret values in built bundles | **0 hits** across 748 production files (16 secret values checked) |
| Semgrep 1.188.0 (7 rule packs) | 0 security findings; 12 informational gas suggestions in Solidity |
| Slither 0.11.6 | 0 high, 0 medium; 9 low (timestamp comparisons), 1 informational |
| OWASP ZAP 2.17.1 quick scan (spider + active), production build | 1 medium (CSP `style-src 'unsafe-inline'`, accepted), 1 informational |

## 1. Smart contracts

`npm run test:contracts` runs 27 tests in `contracts/test/CommitmentRegistry.test.ts`. They were last run after the dependency override, and all passed.

The tests cover:
- creation;
- funding;
- event recording and replay;
- an unauthorised adapter;
- approval, including unauthorised approval and self-approval;
- single payment;
- deadline and refund;
- dependent activation;
- unknown and closed parents;
- the dependents and batch caps;
- reentrancy via a malicious token;
- rejection of fee-on-transfer tokens.

## 2. Unit tests

| File | Tests | Passed |
| --- | --- | --- |
| `web/tests/unit/chocolateGame.test.ts` (mini-game state machine) | 6 | 6 |
| `web/tests/unit/schemas.test.ts` (validation, PR allow-list, status, keys) | 11 | 11 |

## 3. API integration tests

These run against the live stack and reset the local demo first.

| File | Tests | Passed |
| --- | --- | --- |
| `web/tests/api/workflow.test.ts` | 28 | 28 |
| `web/tests/api/wallet.test.ts` | 7 | 7 |

**Full scenario (all steps through the API, real transactions):**
- B creates its commitment and deposits 100 tCOC.
- C creates and funds its own dependent commitment (60 tCOC).
- Library A's simulated critical release is submitted by the event adapter; only B is activated.
- A contributor submits work, and B's maintainer approves on-chain.
- Execution pays the contributor exactly 100 tCOC and activates C, leaving C's 60 tCOC in escrow.
- The activity history contains every on-chain event.

**Negative and security cases, all verified:**

- *Commitments and events:*
  - non-owner creation returns 403;
  - invalid input returns 400;
  - an unauthorised event returns 401 or 403;
  - a replayed event returns 409, and the contract reports `EventAlreadyRecorded`;
  - an unregistered adapter is rejected by the contract (`NotEventAdapter`).
- *Submissions:*
  - `javascript:`, SSRF-style and malformed PR references return 400;
  - a duplicate submission returns 409;
  - a funding-project member submitting for their own bounty gets 403;
  - another contributor reading a private submission gets 404 (IDOR).
- *Approval, execution and refund:*
  - Project C's maintainer approving B's bounty gets 403 from the API, and the contract reports `NotMaintainer`;
  - execution before approval returns 422 `InvalidStatus`;
  - duplicate execution is rejected;
  - refund by a non-funder returns 403, and refund before the deadline is rejected.
- *Request handling and headers:*
  - CSRF (missing token or foreign Origin) returns 403;
  - wrong content type returns 415, an oversized body 413, an unsupported method 405;
  - SQL injection text is treated as plain text;
  - security headers are present;
  - authentication rate limit returns 429.
- *Authentication:*
  - forged SIWE returns 401;
  - an unsigned webhook returns 401;
  - sign-out invalidates the session on the server.
- *Wallet path:*
  - a signature from a different key returns 401;
  - a valid SIWE sign-in works, and nonce reuse returns 401;
  - the local faucet funds once (a second request returns 409);
  - `/api/tx/track` rejects a transaction calling the wrong function (400), an approval for another spender (400), and a transaction sent by another account (403);
  - it accepts the matching transaction.

**Transaction evidence** from the final API run against the production build (local chain, chain id 31337). Each receipt was re-checked on the chain afterwards with `eth_getTransactionReceipt`, and all were `success`:

| Step | Transaction hash | Block | Gas used | Logs |
| --- | --- | --- | --- | --- |
| B `createCommitment` | `0xbd74c64cd16c6706b3b64bcc5cea82673908fd448f8b0c5c4bca5df5d461a4bb` | 9 | 191,061 | 1 |
| B `approve` (token allowance) | `0x62d1d1eaec3006c44f7dc48905b2f477dfffd1f6fdb66ceb6a53765130aa4fa9` | 10 | 46,378 | 1 |
| B `fundCommitment` | `0x1092560286ee069fd0178de15b4f05e2567c45b70a5a1892ccdcb81974442a48` | 11 | 93,554 | 2 |
| C `createCommitment` (dependent) | `0x22edda8ea187231c1a6d338c00245efacce1c561b2e16edae643564d33755f41` | 12 | 218,587 | 1 |
| C `approve` (token allowance) | `0xe2515397d750765b0bfa05ef6f9d4350d460a7c30935019eafcc4575ce2da557` | 13 | 46,378 | 1 |
| C `fundCommitment` | `0x2d0be60c471c46ee342d473312f03ef15c0160d94effa224f52ee3ac7a6d38b1` | 14 | 59,354 | 2 |
| Adapter `submitEvent` | `0x760d9b26529c9e99491db74c9df2d03d40d6ae61f324b0d57219a4c4a50728dd` | 15 | 108,236 | 2 |
| Maintainer `approve` | `0x7251df91194f8346fbbbe7069cd7d20ed5d5d36a2d2097786e3aa5f1cd7ecf37` | 16 | 61,895 | 1 |
| `execute` (pay + activate C) | `0x66460c93caa849f576406c2804b75a7092f6a561ab9bfe890a964909280eec86` | 17 | 132,998 | 4 |

These hashes exist only on the local development chain. Because the demo reset reverts to the same snapshot, a transaction with identical sender, nonce and calldata produces the same hash in a later run. The commitment creations differ between runs because their metadata hash includes a random salt.

## 4. Browser tests (Playwright)

The specs are in `web/tests/e2e/`.

| Test | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Guided demo completes all seven steps on-chain, rejects re-execution, shows history | Passed | not run (Chromium only, it resets shared state) | not run |
| Landing headline and calls to action | Passed | Passed | Passed |
| Primary navigation has exactly Overview, Ecosystem, Commitments, Activity | Passed | Passed | Passed |
| 10 pages load with no console errors or CSP violations; unknown route is 404 | Passed | Passed | Passed |
| Chocolate Chain mini-game: six stages, final buttons, comparison table, Play Again | Passed | Passed | Passed |
| No horizontal overflow at 360, 768, 1024, 1440 px (4 tests) | Passed | Passed | Passed |
| Mobile menu opens | Passed | Passed | Passed |
| axe: no serious or critical violations | Passed | Passed | Passed |
| `prefers-reduced-motion` disables animation | Passed | Passed | Passed |
| Security headers on pages | Passed | Passed | Passed |

**Run order:**
- The three-browser run (37 tests) used the development server.
- Some server-side changes followed: error decoding, wallet-transaction verification, the development-only CSP WebSocket source, the seed and the startup lock-file check.
- After them, the Chromium suite (13 tests) was re-run against the production build, and all passed.
- Firefox and WebKit were not re-run after those server-side changes.

## 5. Persistence

1. Started PostgreSQL and the chain with `node scripts/dev.mjs --no-web`, and the production server with `next start`.
2. Ran the API scenario.
3. Recorded the commitments (B Executed, C Active).
4. Stopped only the web server and started it again.
5. The commitments, statuses and 11 on-chain activity entries were identical after the restart.

Restarting the whole stack redeploys the local chain and clears chain-linked records by design (documented in DEPLOYMENT.md).

## 6. Security scans

### Dependency audit (`npm audit`)

| Package set | Before | After fixes |
| --- | --- | --- |
| root | 0 | 0 |
| web | 3 high (`effect` ReDoS, GHSA-7589-6fvf-x4pw, via the Prisma CLI) | **0**: `effect` overridden to 3.22.6 |
| contracts | 15 high | **12 high**: `ws` DoS (GHSA-37g9-w4hg-h9qr) fixed by overriding to 8.23.1 |

The 12 remaining contracts findings all come from one advisory: `zod` 3.25.76 (GHSA-mrhx-c7xc-m3w5, memory use with oversized collections). It is a dependency of the Hardhat development toolchain.
- No patched 3.x release exists. The fix suggested by npm downgrades Hardhat to version 2, a breaking change.
- That `zod` validates only local Hardhat configuration. It is not part of the web application, which uses the patched `zod` 4.6.7.
- Accepted as a development-only risk.

### Secrets

**Gitleaks 8.30.1:**
- Run as `gitleaks dir` with `.gitleaks.toml`: default rules, ignoring `node_modules` and build output, with redaction on.
- The project is not a git repository, so there was no history to scan.
- 6 findings:
  - `.env` lines 9 and 24 (`LOCAL_PG_ADMIN_PASSWORD`, `WEBHOOK_SECRET`). These are random local secrets generated by `npm run setup` in a git-ignored file. Expected; values not printed.
  - `deployments/31337.json` lines 5, 11, 15, 19. False positives: a public token address and public keccak project keys.

**Bundle scan** (`.local/bundle-scan.mjs`):
- Checked 16 secret values: the mnemonic, 12 derived development private keys, the webhook secret, and the PostgreSQL admin and application passwords.
- 0 hits across 748 production files (`.next/static`, `.next/server`).
- 0 hits across 912 files covering the development bundles, the source, `scripts/`, `config/` and the contracts.
- No source maps were published in `.next/static`.

### Semgrep 1.188.0

- Packs: `p/typescript`, `p/react`, `p/nextjs`, `p/secrets`, `p/owasp-top-ten`, `p/smart-contracts`, `p/javascript`. Metrics off.
- 136 files scanned.
- 0 security findings.
- 12 informational gas-optimisation suggestions in the Solidity files (payable constructors, nested ifs, unchecked loop counters).
- Two generated Prisma client files could not be parsed. They are generated code and were not reviewed.

### Slither 0.11.6 (solc 0.8.28, optimizer on, cancun)

| Contract | High | Medium | Low | Informational |
| --- | --- | --- | --- | --- |
| CommitmentRegistry | 0 | 0 | 9 (`timestamp`) | 1 (`cyclomatic-complexity` of `createCommitment`) |
| TestBountyToken | 0 | 0 | 0 | 0 |

The timestamp findings are deadline comparisons. Validators can only shift time by seconds and deadlines are at least 10 minutes long, so they are accepted.

### OWASP ZAP 2.17.1

Quick scan (traditional spider and active scan) against `http://localhost:3000`, our own local instance.

| Run | Findings |
| --- | --- |
| Development server | Medium: CSP wildcard (`connect-src ws: wss:`), CSP `'unsafe-eval'` (dev only), CSP `style-src 'unsafe-inline'`. Low: timestamp disclosure in the React development bundle. Informational: suspicious comments in library code, user-agent fuzzer. |
| Fix applied | Development `connect-src` narrowed to the app's own WebSocket host |
| **Production build** | **Medium: CSP `style-src 'unsafe-inline'`** (accepted: needed for SVG geometry; scripts stay nonce-only). Informational: user-agent fuzzer. No other alerts. |

## 7. Issues found by validation and fixed

| # | Issue | Found by | Fix |
| --- | --- | --- | --- |
| 1 | After a demo reset, the indexer skipped new events. viem cached the block height for about 4 s, so the reverted chain looked higher than it was. | API tests | Read the height with `cacheTime: 0`; compare-and-set update of the sync cursor |
| 2 | An aborted poll was treated as a successful empty response, which crashed the demo page (`undefined.filter`) | Browser test | `api()` re-throws aborts and rejects unreadable success bodies |
| 3 | Demo buttons re-enabled before fresh state loaded, causing a double step (`InvalidStatus`) | Browser test | Wait for the latest reload, including superseded ones, before re-enabling |
| 4 | Horizontal overflow at 360 px (demo grid) and 1024 px (header) | Browser test | `min-width: 0` on grid children; menu collapses below 1120 px |
| 5 | `aria-label` on an element without a role (loading skeleton) | axe (Firefox, WebKit) | Added `role="status"` |
| 6 | `/api/tx/track` did not check calldata, so unrelated registry transactions could be attached to a commitment | Review during documentation | Function, spender and commitment reference are now verified; 7 wallet tests added |
| 7 | Revert names were lost when two copies of viem were loaded after a hot reload | API tests | Errors matched by name along the `cause` chain |
| 8 | Development CSP allowed any WebSocket host | ZAP | Narrowed to the app's own host |
| 9 | Deprecated `interest-cohort` Permissions-Policy entry produced a console warning | Browser check | Removed |
| 10 | Vulnerable `ws` and `effect` versions | npm audit | npm overrides to patched versions |
| 11 | `TRUST_PROXY` setting existed but did nothing | Review | Removed; proxy requirement documented |
| 12 | A hard stop left a stale PostgreSQL lock file | Restart test | Removed at start when its process no longer exists |
| 13 | `prisma generate` was not part of the start script (needed on a fresh clone) | Review | Added to `scripts/dev.mjs` |
| 14 | On a public network no one would receive project roles | Review | Seed grants OWNER and MAINTAINER to the on-chain owners, plus optional `SEED_MAINTAINERS` |

## 8. Not run or blocked

| Item | Status | Reason |
| --- | --- | --- |
| Public testnet (Sepolia) deployment and tests | **Blocked** | No RPC endpoint, funded deployer key, domain or hosting was provided |
| ZAP against a public URL | **Not run** | No public deployment; only our own local instance was scanned |
| Git history secret scan | **Not run** | The project folder is not a git repository |
| Firefox and WebKit re-run after the final server-side changes | **Not run** | Chromium was re-run on the production build instead |
| Independent contract audit | **Not done** | Outside the scope of the hackathon |
| Licence review of transitive dependencies | **Not done** | Direct dependencies only (THIRD_PARTY_LICENSES.md) |
| Real wallet extension (for example MetaMask) by hand | **Not run** | The wallet path was tested with programmatic SIWE and transactions (`wallet.test.ts`) instead |
