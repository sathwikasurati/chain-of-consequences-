# Architecture

## Overview

```
 Browser (Next.js client)                     Browser wallet (optional, EIP-1193)
   │  JSON over HTTPS, session cookie + CSRF header        │ signs SIWE message / sends tx
   ▼                                                       ▼
 Next.js server (App Router route handlers)  ──────────►  EVM chain (Hardhat local / Sepolia)
   │  authz, validation, rate limits, tx prepare/track       CommitmentRegistry + ERC-20 test token
   │  event adapter (server key) ──── submitEvent ────────►
   │  indexer: pulls contract events ◄───────────────────────
   ▼
 PostgreSQL (Prisma): users, sessions, projects, members, commitment drafts and
 descriptions, submissions, repo events, transactions, indexed chain events, rate limits
```

There are three components:

1. **Smart contracts** (`contracts/`): `CommitmentRegistry` holds escrow and enforces every state transition. `TestBountyToken` is a fixed-supply ERC-20 used as the bounty currency.
2. **Web application** (`web/`): a Next.js 16 app. React pages for the UI and route handlers under `/api` for everything else. There is no separate backend service.
3. **PostgreSQL**: the off-chain record. Descriptions, submissions, memberships, sessions and an index of chain events.

## On-chain versus off-chain

| Concern | Where | Why |
| --- | --- | --- |
| Escrowed funds, commitment status, maintainer, funder, deadline, amount, approved contributor | **Contract** (authoritative) | Must not depend on trusting the server |
| Who may approve | **Contract** (`maintainer` per commitment) and **API** (project MAINTAINER role) | Defence in depth |
| Titles, condition and action text, recipient rule | **Database**, bound to the chain by `metadataHash` | Free text is expensive and public on-chain |
| Submissions (PR reference, description) | **Database**, bound on approval by `submissionHash` | Private until reviewed |
| Event history | **Contract events**, mirrored into `ChainEventLog` by the indexer | Fast queries; the chain stays the source of truth |
| Status shown in the UI | Mirror columns written **only by the indexer** from `getCommitment()` | The UI never displays a status the chain has not confirmed |

`Expired` is derived, not stored: a commitment whose deadline has passed and which is not Executed or Refunded is shown as Expired (`isExpired()` on-chain, `displayStatus()` off-chain).

## Contract: `CommitmentRegistry`

Solidity 0.8.28 (EVM `cancun`), OpenZeppelin 5.6.1: `Ownable2Step`, `ReentrancyGuard`, `SafeERC20`. The bounty token is fixed at deployment (`immutable`).

**State machine**

```
Created ──fund──► Funded ──event or parent executed──► Active ──approve──► Approved ──execute──► Executed
                     │                                    │                   │
                     └──────── refund (funder, after deadline) ───────────────┴──► Refunded
```

**Triggers:** `CriticalRelease`, `SecurityVulnerability`, `BreakingRelease` (activated by the event adapter), `CommitmentExecuted` (activated when the parent commitment is executed).

**External functions**

| Function | Caller | Checks |
| --- | --- | --- |
| `registerProject(projectKey, owner)` | contract owner | non-zero owner |
| `setEventAdapter(adapter, allowed)` | contract owner | non-zero address |
| `createCommitment(projectKey, maintainer, trigger, sourceProject, parentId, amount, deadline, metadataHash)` | registered owner of `projectKey` | amount 1 to 1e30, deadline 10 minutes to 365 days ahead, valid trigger; for dependents: parent exists, is open, not expired, at most 5 dependents |
| `fundCommitment(id)` | the funder | status Created, before deadline; balance-delta check rejects fee-on-transfer tokens |
| `submitEvent(eventId, sourceProject, eventType, ids[])` | allowed event adapter | event id not seen before, at most 10 ids, each Funded, matching trigger and source, not expired |
| `approve(id, contributor, submissionHash)` | the commitment's maintainer | status Active, before deadline, contributor non-zero and not the maintainer |
| `execute(id)` | anyone | status Approved, before deadline. Effects first (status, escrow total, events, dependent activation), transfer last |
| `activateDependentCommitment(id)` | anyone | parent Executed, child Funded and not expired (fallback if automatic activation was skipped) |
| `refund(id)` | the funder | after deadline; status Funded, Active or Approved |
| `getCommitment`, `dependentsOf`, `isExpired`, `totalEscrowed` | view | |

**Events:** `ProjectRegistered`, `EventAdapterUpdated`, `CommitmentCreated`, `CommitmentFunded`, `EventRecorded`, `CommitmentActivated`, `Approved`, `CommitmentExecuted`, `DependentCommitmentActivated`, `Refunded`.

**Custom errors** are decoded by the API into readable messages (`web/src/lib/server/errors.ts`), for example `NotMaintainer`, `InvalidStatus`, `EventAlreadyRecorded`, `NotEventAdapter`, `DeadlinePassed`, `SelfApproval`.

**Identifiers**

- Project key: `keccak256("coc:project:" + slug)`.
- Event id: `keccak256("coc:event:{chainId}:{registry}:{slug}:{type}:{version}")`. The same release can be recorded only once, on-chain and in the database (`RepoEvent.eventKey` is unique).
- `metadataHash`: keccak256 of the canonical JSON (keys sorted) of the off-chain commitment record, including a random 128-bit salt.
- `submissionHash`: keccak256 of the canonical JSON of the submission record (including a salt), bound on-chain at approval.

## Transaction flow

Every on-chain action goes through two API calls, so authorisation is checked before anything is signed:

1. `POST /api/tx/prepare {action, commitmentId | submissionId}`. The server:
   - loads the session;
   - checks the project role (for example only a MAINTAINER of Project B, whose address is the commitment's maintainer, can approve);
   - checks the off-chain state;
   - simulates the call against the chain (`simulateContract`), so a revert is reported before signing.
2. Then one of two signing paths:
   - **Wallet users:** the server returns `{to, data, chainId}`. The wallet signs and sends. The client posts the hash to `POST /api/tx/track`. The server checks that the transaction was sent by the signed-in address, is addressed to the expected contract, calls the function for the declared action, and refers to the same commitment (on-chain id, or `metadataHash` for creation; the registry as spender for token approvals). It then waits for the receipt (handling replacement).
   - **Demo identities (local chain only):** the server signs with the persona's disposable local key and waits for the receipt.
3. After the receipt, the indexer runs (`syncChain`). It reads the new events and re-reads each touched commitment with `getCommitment()`. Only then does the UI show the new status.

A step is never shown as successful before its receipt is confirmed. Failed (reverted) and replaced transactions are recorded as such.

## Event adapter

`POST /api/events` (Library A's owner or maintainer) and `POST /api/webhooks/release` (HMAC-signed, GitHub-style) both feed `processRepoEvent()`:

1. Validate and normalise the event, and reject duplicates by `idempotencyKey` and by `eventKey`.
2. Find funded, unexpired commitments whose trigger and source project match (at most 10).
3. Submit `submitEvent` with the adapter's own key (account index 1 locally, `EVENT_ADAPTER_PRIVATE_KEY` elsewhere) and record the transaction.

The adapter is a trusted role. It can activate matching commitments but cannot approve, execute, refund or move funds.

## Indexer

`syncChain()` (`web/src/lib/server/indexer.ts`) pulls `CommitmentRegistry` logs in 2,000-block chunks from the last indexed block. It stores them idempotently (unique on chain, transaction hash and log index) and refreshes every touched commitment from the contract.

- **Cursor updates are compare-and-set.** A sync that started before a demo reset cannot overwrite the new cursor.
- **The block height is read without caching.** It is called on demand (before preparing transactions, after receipts, and when the dashboards poll), throttled to once per second.

Commitments created directly against the contract, outside this app, are imported and labelled as such.

## Authentication and sessions

- **Sign-In with Ethereum (EIP-4361):**
  - The server issues a single-use nonce (5 minutes).
  - The client signs the message.
  - The server verifies domain, URI origin, chain id, freshness and signature (EOA or ERC-1271/6492), then consumes the nonce atomically.
- **Sessions:** a random 256-bit token in an `HttpOnly`, `SameSite=Strict` cookie (`__Host-` prefixed on HTTPS). Only its SHA-256 is stored. Default lifetime is 8 hours. Users can sign out of all sessions.
- **Demo identities:**
  - They only exist when `DEMO_MODE=true` AND `CHAIN_ID=31337` AND `APP_URL` is localhost.
  - Otherwise the demo routes return 404 and demo sessions are rejected.
  - Their addresses cannot sign in through SIWE, so they cannot be used to impersonate a real account.

## Authorisation model

Roles are per project (`ProjectMember.role`: `OWNER` or `MAINTAINER`).

| Action | Required |
| --- | --- |
| Create a commitment draft, create on-chain, fund | OWNER of the funding project (and the funder address for funding) |
| Publish a release event | OWNER or MAINTAINER of the source project |
| Submit work | Any signed-in user who is not a member of the funding project |
| View a submission | Its contributor, or a MAINTAINER/OWNER of the funding project |
| Approve or reject | MAINTAINER of the funding project whose address is the commitment's `maintainer` |
| Execute | Anyone (the contract pays only the approved contributor) |
| Refund | The funder, after the deadline |

Object IDs are never trusted on their own. Every handler loads the object and checks the caller's relationship to it, returning 404 rather than 403 where existence should not leak.

## Database schema (main tables)

`User`, `Session`, `AuthNonce`, `Project`, `ProjectDependency`, `ProjectMember`, `Commitment` (draft fields, `metadataHash`, on-chain id and mirrored status), `Submission`, `RepoEvent`, `ChainTransaction`, `ChainEventLog`, `Activity`, `SyncState`, `RateLimitBucket`, `DemoState`. See `web/prisma/schema.prisma`.

## Front end

- Next.js App Router with server-rendered shells and client components that fetch JSON from the API.
- Pages: Landing, Overview, Ecosystem, Commitments (list, detail, create wizard), Review, Activity, Account, Demo, Privacy, Terms, Team.
- The ecosystem graph is plain SVG. Signals animate along edges (requestAnimationFrame) only when the indexer reports a new on-chain event.
- All animation is CSS, SVG or requestAnimationFrame, and is disabled under `prefers-reduced-motion`.
- The "Chocolate Chain" mini-game is a pure reducer (`web/src/lib/shared/chocolateGame.ts`) and never calls the API.

## Local runtime

`scripts/dev.mjs` starts, in order:
- embedded PostgreSQL;
- the Hardhat node (mnemonic from `.env`);
- deployment, if needed (with an `evm_snapshot` baseline for the demo reset);
- `prisma generate`, `prisma migrate deploy` and the seed;
- Next.js on `localhost:3000`.

It stops all child processes on exit.
