# Implementation audit

Each requirement from the PS-BLK-01 brief and the additional requirements, where it lives, its status, and how it was checked.

- **Done:** implemented, and an automated test checks it.
- **Done (reviewed):** implemented and checked by hand or by code review, without a dedicated automated test.
- **Partial:** part of the requirement is implemented.
- **Blocked:** needs something the team must provide.

Test results are in [VALIDATION_REPORT.md](VALIDATION_REPORT.md).

## Core workflow (15 steps)

| # | Requirement | Location | Status | Checked by |
| --- | --- | --- | --- | --- |
| 1 | Project B creates a conditional commitment (WHEN / IF / THEN) | `CommitmentRegistry.createCommitment`, `api/commitments`, `tx/prepare` | Done | Contract tests; API workflow step 1 |
| 2 | B deposits 100 test tokens into escrow | `fundCommitment`, `approveToken` action | Done | API step 2 (escrow = 100 tCOC) |
| 3 | C creates its own independently funded dependent commitment | `createCommitment` with `CommitmentExecuted` trigger | Done | API step 3; contract dependents tests |
| 4 | Library A publishes a critical release (simulated, labelled) | `api/events`, `eventAdapter.ts`; "Simulated event" tag | Done | API steps 4 to 6 |
| 5 | Authorised adapter submits it on-chain | `submitEvent` (adapter key) | Done | API steps 4 to 6; probe `fakeEventAdapter` |
| 6 | B's commitment becomes Active (C does not) | `_activate`, trigger and source matching | Done | API asserts B Active, C Funded |
| 7 | Contributor submits PR details | `api/submissions` | Done | API step 7 |
| 8 | Maintainer reviews | `/review`, `api/reviews`, commitment detail | Done (reviewed) | The review decision (approve, reject, unauthorised reviewer) is covered by API tests; the `/review` page and `api/reviews` list have no automated test |
| 9 | Unauthorised approval rejected | API role + address check; contract `NotMaintainer` | Done | API 403 + contract probe |
| 10 | Maintainer approves on-chain, contributor bound | `approve(id, contributor, submissionHash)` | Done | API steps 8 to 10 |
| 11 | Execution verifies state, approval and deadline | `execute` | Done | Contract tests; API execute-before-approval 422 |
| 12 | Pays the approved contributor | `execute` transfer | Done | API: contributor balance +100 tCOC |
| 13 | Emits `CommitmentExecuted` | Contract event, indexer | Done | API step 15 activity kinds |
| 14 | C's commitment activates | `_activateDependents` | Done | API: C Active, 60 tCOC still escrowed |
| 15 | Dashboard shows the full history | `/activity`, `Timeline.tsx`, indexer | Done | Browser demo test; API activity test |
| | Never show success before chain confirmation | `runAction`, demo `step()`, receipts awaited, indexer re-reads status | Done | Browser demo test; code review |
| | Real transactions, simulated parts labelled | `LayerTag`, demo identity tags | Done | Evidence table (9 real receipts) |

## Pages and interface

| Requirement | Location | Status | Checked by |
| --- | --- | --- | --- |
| Landing: headline, Explore Demo, Open Dashboard | `app/page.tsx` | Done | Browser test |
| Overview | `app/overview` | Done | Page-load test |
| Ecosystem graph (zoom, pan, keyboard, legend) | `components/EcosystemGraph.tsx` | Done (reviewed) | Page-load and axe tests |
| Commitments list with search and filters | `app/commitments` | Done (reviewed) | Page-load test; the search query is tested only for SQL-injection text; the status filters have no automated test |
| Create wizard | `app/commitments/new/CreateWizard.tsx` | Done (reviewed) | Page-load test; the same API path is covered by API tests. No browser test drives the wizard itself |
| Commitment detail: lifecycle, submissions, approve or reject, transaction history | `app/commitments/[id]` | Done (reviewed) | Browser demo test follows its links |
| Activity | `app/activity` | Done | Browser demo test |
| Guided Demo Mode | `app/demo/DemoView.tsx` | Done | Browser demo test (7 steps on-chain) |
| Privacy, Terms, About Team | `app/privacy`, `app/terms`, `app/team` | Done | Page-load test. The legal pages describe the local MVP and contain no invented contact details |
| Navigation limited to Overview, Ecosystem, Commitments, Activity | `components/SiteHeader.tsx` | Done | Browser test |
| Responsive (360 to 1440 px) | `globals.css` | Done | Browser tests at 4 widths |
| Accessibility | All pages | Done | axe (0 serious or critical) in 3 browsers |

## Design rules

| Requirement | Status | Checked by |
| --- | --- | --- |
| Light classical palette (#FAF9F6 etc.), Times New Roman headings | Done (reviewed) | `globals.css` |
| No purple gradients, neon, pill buttons, emoji, em dashes in visible copy, fake statistics | Done | Source scan for em dashes and emoji (0); statistics come from live data |
| Meaningful animation only (CSS, SVG, requestAnimationFrame) | Done (reviewed) | Code review |
| Respect `prefers-reduced-motion` | Done | Browser test |

## Mini-game: "Learn by Playing"

| Requirement | Location | Status | Checked by |
| --- | --- | --- | --- |
| Title, subtitle, "Try the Mini Demo" | `app/page.tsx` | Done | Browser test |
| The Chocolate Chain: six stages, Alex, Mia, Sam, Robin, Inspector, transparent boxes | `components/learn/ChocolateChain.tsx` | Done | Browser test; 6 unit tests |
| Mia's reward 10 coins; Sam's separate box | `chocolateGame.ts` | Done | Unit tests |
| Play Again, See How This Relates to Blockchain, Explore the Real Dashboard, comparison table | `ChocolateChain.tsx` | Done | Browser test |
| Label "Interactive Educational Simulation — No Real Funds" | `ChocolateChain.tsx` | Done with deviation | Rendered as "Interactive Educational Simulation: No Real Funds", because the same brief forbids em dashes in visible copy |

## Technology

| Requirement | Status |
| --- | --- |
| Next.js + TypeScript | Done (Next.js 16.5, TypeScript 5.9) |
| PostgreSQL + Prisma | Done (PostgreSQL 18.7 embedded locally, Prisma 7.10) |
| Solidity + Hardhat + OpenZeppelin | Done (0.8.28, Hardhat 3.24, OpenZeppelin 5.6.1) |
| viem | Done (2.58.10) |
| SIWE authentication | Done |

## Security requirements

| Requirement | Status | Checked by |
| --- | --- | --- |
| Project-scoped roles | Done | API 403 tests |
| CSRF protection | Done | API 403 tests |
| Rate limiting | Done | API 429 test |
| CSP and security headers | Done | API and browser header tests; ZAP |
| Input validation | Done | Unit and API tests |
| IDOR protection | Done | API 404 test |
| No hard-coded secrets | Done | Gitleaks; bundle scan |
| Demo identities labelled; no bypass into real accounts | Done | Startup guards; SIWE block for demo addresses |
| No production reset endpoint | Done | Reset exists only in local Demo Mode |
| Secret scan, dependency audit, Semgrep, Slither, ZAP | Done | All run; results in the validation report |
| Never claim the app is unhackable | Done | Documents state limits and residual risks |

## Deliverables

| Item | Status |
| --- | --- |
| README.md, ARCHITECTURE.md, SECURITY.md, THREAT_MODEL.md, VALIDATION_REPORT.md, DEPLOYMENT.md, DEMO_GUIDE.md, THIRD_PARTY_LICENSES.md, IMPLEMENTATION_AUDIT.md, `.env.example` | Done |
| PowerShell start script and cross-platform instructions | Done (`start-local.ps1`, `npm run start:local`) |
| Public testnet deployment | **Blocked**: no RPC, funded keys, domain or hosting provided (see DEPLOYMENT.md) |

## Environment readiness

| Component | Status on this machine |
| --- | --- |
| Node.js / npm | 26.12.1 / 11.20 |
| PostgreSQL | Embedded PostgreSQL 18.7 (no system install needed) |
| Local chain | Hardhat 3.24 node, chain id 31337 |
| Playwright browsers | Chromium, Firefox and WebKit installed |
| Java | 26.0.2 (used for ZAP) |
| Docker | CLI present, no daemon running (not needed) |
| Git | The project folder is not a git repository |
| Security tools | Slither 0.11.6, Semgrep 1.188.0, Gitleaks 8.30.1 and ZAP 2.17.1 were installed in a temporary tools folder outside the project; they are not project dependencies |
| Public deployment prerequisites | Missing: Sepolia RPC URL, funded deployer and adapter keys, project owner addresses, domain, hosting, legal operator details |
