# Threat model

Scope: the Chain of Consequences MVP (contracts, Next.js app and API, PostgreSQL) as run locally and as it would be deployed to a public testnet. Method: assets, actors and trust boundaries, then threats per boundary using STRIDE, each with its mitigation, the test that checks it, and residual risk.

## Assets

| Asset | Why it matters |
| --- | --- |
| Escrowed tokens in `CommitmentRegistry` | Loss or misdirection is the worst outcome |
| Integrity of commitment status and history | Projects act on it; it must reflect the chain |
| Event adapter key | Can activate commitments |
| Contract owner key | Registers projects and adapters |
| User sessions | Act as a project owner or maintainer |
| Submissions (before review) | Contributors' unpublished work details |
| Local development secrets (`.env`) | Mnemonic, database password, webhook secret |

## Actors

- **Anonymous visitor:** can read public dashboards.
- **Signed-in user (contributor):** can submit work.
- **Project owner:** creates and funds commitments for their project.
- **Project maintainer:** approves or rejects work for their project's commitments.
- **Event adapter (server):** submits release events on-chain.
- **Contract owner (deployer):** registers projects and adapters.
- **Attacker:** may be anonymous or hold any of the roles above, including a malicious maintainer of another project.

## Trust boundaries

1. Browser ↔ Next.js API (HTTP, cookies)
2. Wallet ↔ chain (signed transactions)
3. Next.js server ↔ chain RPC (server keys: event adapter; demo keys locally)
4. Next.js server ↔ PostgreSQL
5. External release source ↔ webhook endpoint

## Threats and mitigations

| # | Threat (STRIDE) | Mitigation | Verified by |
| --- | --- | --- | --- |
| T1 | **Spoofing:** sign in as another address | SIWE with server nonce, domain/URI/chain checks, atomic nonce consumption | API tests: forged signature 401, wrong key 401, nonce reuse 401 |
| T2 | **Spoofing:** use a demo identity against a real deployment | Demo routes 404 unless local chain + localhost + `DEMO_MODE`. Startup refuses `DEMO_MODE` elsewhere. Demo addresses blocked from SIWE | Startup validation in `env.ts`; review |
| T3 | **Spoofing:** submit a fake release event | API: only OWNER/MAINTAINER of the source project. Contract: only allowed adapters (`NotEventAdapter`). Webhook: HMAC | API tests 401/403; probe `fakeEventAdapter`; webhook 401 test |
| T4 | **Tampering:** approve a bounty for another project | API: MAINTAINER role and address equal to the commitment's maintainer. Contract: `NotMaintainer` | API test 403 + contract probe `NotMaintainer` |
| T5 | **Tampering:** maintainer approves themselves or a colleague | Contract rejects self-approval. API blocks members of the funding project from submitting | Contract test `SelfApproval`; API test 403 |
| T6 | **Tampering:** execute twice or before approval | Contract state machine (`InvalidStatus`), checks-effects-interactions, `nonReentrant` | Contract tests incl. reentrant token; API tests 422 |
| T7 | **Tampering:** replay an old event to re-activate commitments | Unique event id on-chain (`EventAlreadyRecorded`) and in the database | API test 409; probe `replayEvent`; contract test |
| T8 | **Tampering:** attach unrelated transactions to a commitment | `/api/tx/track` checks sender, target contract, function and commitment reference | `tests/api/wallet.test.ts` |
| T9 | **Tampering:** CSRF from another site | `SameSite=Strict`, per-session CSRF token, Origin / Sec-Fetch-Site checks | API test 403 for missing token and foreign origin |
| T10 | **Tampering:** SQL or NoSQL injection, mass assignment | Prisma parameterised queries; strict Zod schemas reject unknown fields | Unit + API tests (SQL text search, extra fields) |
| T11 | **Tampering:** XSS through submissions or titles | React text escaping, no raw HTML, nonce CSP with `strict-dynamic`, URL allow-list for PR references | API test (stored payload returned as JSON text); unit tests; ZAP |
| T12 | **Repudiation:** dispute who approved or was paid | On-chain `Approved` and `CommitmentExecuted` events with addresses; `submissionHash` binds the off-chain record | Indexed activity history |
| T13 | **Information disclosure:** read other contributors' submissions (IDOR) | Ownership/role checks; 404 for inaccessible ids | API test 404 |
| T14 | **Information disclosure:** secrets in the client bundle or logs | Secrets only server-side; sanitised logs; bundle scanned for every secret value | Bundle scan (0 hits); Gitleaks |
| T15 | **Denial of service:** flood the API | Rate limits per IP, per user and global; 16 KB bodies; bounded lists | API test 429 |
| T16 | **Denial of service:** unbounded loops in the contract | Max 10 ids per event, 5 dependents per parent | Contract tests `BatchTooLarge`, `TooManyDependents` |
| T17 | **Elevation of privilege:** reach admin or reset functions | Reset exists only in local Demo Mode and only reverts the local snapshot; contract admin functions are `onlyOwner` | Review; route returns 404 outside Demo Mode |
| T18 | **Supply chain:** vulnerable dependencies | Pinned lockfiles, `npm audit`, overrides for patched transitive versions | Audit results in the validation report |

## Residual risks and assumptions

| Risk | Status |
| --- | --- |
| **Trusted event adapter.** A stolen adapter key could submit a fabricated release and activate matching commitments early. | Accepted for the MVP. It cannot approve or move funds, and activation still needs maintainer approval before any payment. Future: multi-source attestation or signed upstream releases. |
| **Trusted maintainers.** A maintainer can approve low-quality work or collude with a contributor outside the project. | Inherent to the design. The approval is public and attributable on-chain. |
| **Contract owner key.** Can register projects and adapters. | Must be a hardware wallet or multisig on any public network; `Ownable2Step` prevents accidental transfer. |
| **IP spoofing without a proxy.** Next.js keeps a client-supplied `X-Forwarded-For`. | Production must run behind a proxy that overwrites it. Global and per-user buckets still bound abuse. |
| **Inline styles allowed by CSP.** | Needed for SVG geometry. Script execution stays nonce-only; ZAP reports this as Medium. |
| **Timestamp dependence.** Validators can shift `block.timestamp` slightly. | Deadlines are minutes to days long; Slither's low-severity findings accepted. |
| **No independent audit.** | Required before any deployment that holds value. |
| **Local chain is not persistent.** | Restarting the local stack redeploys contracts and clears chain-linked records (documented). |
