# Chain of Consequences

**When one project changes, the ecosystem responds.**

Chain of Consequences is a hackathon MVP (problem statement PS-BLK-01) by **Team Latent Space**, Amrita Vishwa Vidyapeetham, Coimbatore: Bhavishya, Sathwika, Deepthi and Yasaswini.

Open-source projects depend on each other, but they coordinate by hand. When a library ships a critical fix, every downstream project has to notice it, find someone to do the migration and pay them. Chain of Consequences turns that into **conditional, escrow-backed commitments** that a smart contract enforces:

> **WHEN** Library A publishes a critical release, **IF** Project B's maintainer approves a migration pull request before the deadline, **THEN** pay the contributor 100 test tokens from Project B's escrow.

When that commitment is executed, it can activate the next commitment in the chain, for example Project C's own, separately funded follow-up bounty.

## What is real and what is simulated

| Real (on the local blockchain) | Simulated (clearly labelled in the UI) |
| --- | --- |
| Commitment creation, escrow deposits, event recording, activation, approval, execution, payment, dependent activation, refunds | Library A's upstream release (published by the event adapter on request) |
| Transaction hashes, block numbers, receipts and events shown in the UI | Pull request references such as `SIM-PR-123` |
| Access control enforced by the contract and by the API | The "Learn by Playing" mini-game (browser only, no funds) |

The token (`tCOC`) is a test token with no value. Nothing is deployed to mainnet and no real funds are used.

## Quick start (local)

Requirements: **Node.js 22 or newer** (tested with 26.12.1) and about 1 GB of free disk space. PostgreSQL, the blockchain node and every other service are started for you.

**Windows (PowerShell):**

```powershell
powershell -ExecutionPolicy Bypass -File .\start-local.ps1    # start everything and open the browser
powershell -ExecutionPolicy Bypass -File .\STOP_PROJECT.ps1   # stop everything (from any window)
```

Options for `start-local.ps1`: `-Production` (optimised build), `-NoBrowser`, `-Repair` (reinstall all dependencies from the lockfiles; old folders are kept as timestamped backups).

**macOS, Linux or Windows (any shell):**

```bash
npm ci && npm ci --prefix contracts && npm ci --prefix web
npm run setup          # creates .env with random local secrets (first run only)
npm run start:local    # PostgreSQL + Hardhat chain + contracts + migrations + seed + web
```

When the log shows `READY: http://localhost:3000` (with database, chain and contracts all `ok`), the app is up. Press `Ctrl+C` to stop everything that run started.

The start script:

1. checks Node.js, the dependencies in all three folders (reinstalling incomplete ones with `npm ci`) and the ports;
2. starts an embedded PostgreSQL 18 server on `127.0.0.1:54329` (data in `.local/pgdata`, kept between runs), or **reuses** this project's PostgreSQL if it is already running;
3. starts a local Hardhat chain on `127.0.0.1:8545` using a random mnemonic from `.env` (reused if already running);
4. compiles and deploys the contracts (reused if they are still on the chain);
5. generates the Prisma client, applies migrations and seeds the three demo projects;
6. starts the web app on `http://localhost:3000` (or the next free port if another program uses 3000), waits until `/api/health` reports everything `ok`, prints the URL and opens it.

Running the start script while the stack is already up does not start duplicates; it prints the running URL. If startup fails, the services that run started are stopped again and the real cause is printed (for example PostgreSQL's own error message).

Use `npm run start:local:prod` (or `.\start-local.ps1 -Production`) to build and run the optimised production server instead.

### Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `EPERM: operation not permitted, unlink ... icuuc77.dll` or `... edr.win32-x64-msvc.node` during `npm ci` | A running PostgreSQL or Hardhat node from this project has the file open. Run `.\STOP_PROJECT.ps1`, then `.\start-local.ps1 -Repair`. |
| `FATAL: lock file "postmaster.pid" already exists` | This project's PostgreSQL is still running from an earlier start. The start script now reuses it; `.\STOP_PROJECT.ps1` stops it gracefully. |
| `npm warn install-scripts ... @embedded-postgres/windows-x64` | Its postinstall only recreates symlinks listed in `native/pg-symlinks.json`, which is empty on Windows. It is not needed and does not have to be approved. The same applies to the `esbuild`, `prisma` and `@prisma/engines` notices (the start script runs `prisma generate` itself). |

> The local chain does not persist between restarts. If you restart the stack, the contracts are redeployed and the demo starts again from a clean state. Users and projects stay in PostgreSQL.

## Try it

- **Explore Demo** (`/demo`): a guided, seven-step walkthrough of the full scenario. Every step sends real transactions using clearly labelled demo identities. See [DEMO_GUIDE.md](DEMO_GUIDE.md).
- **Open Dashboard** (`/overview`): overview, ecosystem graph, commitments (search and filters), activity history.
- **Learn by Playing** (on the landing page): "The Chocolate Chain", a one-minute story that explains the idea without any blockchain terms.
- **Sign in** with a browser wallet (Sign-In with Ethereum) or, on the local chain only, as one of the labelled demo identities.

## Tests

Run with the local stack running (`npm run start:local`) for the API and browser tests:

```bash
npm run test:contracts                 # 27 Solidity tests (Hardhat, node:test + viem)
npm run test:web                       # unit tests + API integration tests (Vitest)
(cd web && npx playwright install)    # once: download browsers
npm run test:e2e                       # browser tests in Chromium, Firefox and WebKit
```

The API and browser tests **reset the local demo chain and database**. Leave about a minute between two runs of the API suite: the per-user rate limits (for example five release events per minute) are real and apply to the tests as well.

Latest results are in [VALIDATION_REPORT.md](VALIDATION_REPORT.md).

## Project layout

```
contracts/   Solidity contracts, Hardhat config, tests, deploy script
web/         Next.js app (pages, API routes, Prisma schema, tests)
scripts/     setup.mjs (creates .env), dev.mjs (starts the stack), export-abi.mjs
config/      personas.json (labelled demo identities, local chain only)
deployments/ deployment records written by the deploy script
```

## Documentation

| Document | Contents |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, data flow, contract interface, on-chain/off-chain split |
| [SECURITY.md](SECURITY.md) | Security controls and how to report a problem |
| [THREAT_MODEL.md](THREAT_MODEL.md) | Assets, trust boundaries, threats, mitigations and residual risks |
| [VALIDATION_REPORT.md](VALIDATION_REPORT.md) | Test and scan results from this build |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Local, production build and Sepolia testnet deployment |
| [DEMO_GUIDE.md](DEMO_GUIDE.md) | A presentation script for the four team members |
| [IMPLEMENTATION_AUDIT.md](IMPLEMENTATION_AUDIT.md) | Requirement-by-requirement status |
| [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) | Open-source components used |

## Status

This is a hackathon MVP. It runs end to end on a local chain and has been tested and scanned (see the validation report). It has **not** had an independent security audit and is **not** ready for production or for real funds. See [DEPLOYMENT.md](DEPLOYMENT.md) for what a public testnet deployment still needs.
