# Security

Chain of Consequences is a hackathon MVP. It has been built with security controls throughout and has been tested and scanned (see [VALIDATION_REPORT.md](VALIDATION_REPORT.md)). It has **not** had an independent audit. Do not use it with real funds, and do not deploy it publicly without the steps in [DEPLOYMENT.md](DEPLOYMENT.md). No system is immune to attack; this document describes what is in place and what is known to be missing.

## Reporting a problem

Please report suspected vulnerabilities privately to Team Latent Space through the repository's private vulnerability reporting (GitHub "Report a vulnerability") if it is enabled, or directly to a team member. Do not open a public issue for an unfixed vulnerability. The team has not published a dedicated security contact address.

## Controls

### Smart contract (`CommitmentRegistry`)

- **Checks-effects-interactions.** `execute` and `refund` update status and the escrow total, and emit events, before transferring tokens. Every external entry point that moves tokens is `nonReentrant`. A reentrant token is tested.
- **Single payment.** Only `Approved` commitments can execute, and execution moves them to `Executed`. Duplicate execution reverts with `InvalidStatus`.
- **Roles enforced on-chain:**
  - only the registered project owner creates commitments;
  - only the funder funds or refunds;
  - only the named maintainer approves, and cannot approve themselves (`SelfApproval`);
  - only allowed event adapters submit events;
  - only the contract owner registers projects and adapters (`Ownable2Step`).
- **Replay protection.** Each release event id is accepted once (`EventAlreadyRecorded`).
- **Bounded work.** At most 10 commitments per event and 5 dependents per parent, so loops cannot be made unbounded.
- **Token safety:**
  - The token is fixed at deployment (`immutable`).
  - Transfers use `SafeERC20`.
  - Funding checks the actual balance change and rejects fee-on-transfer tokens.
- **Input limits.** Amounts up to 1e30; deadlines 10 minutes to 365 days ahead; parent must exist, be open and not expired (prevents cycles, since a parent always has a lower id).
- **Custom errors** for every rejected action, decoded into readable messages by the API.

### Web application

- **Authentication.** Sign-In with Ethereum (EIP-4361):
  - single-use nonces that expire after 5 minutes;
  - the domain, URI, chain id and freshness are checked;
  - the nonce is consumed atomically, so a signed message cannot be replayed.
- **Sessions:**
  - 256-bit random token in an `HttpOnly`, `SameSite=Strict` cookie; `Secure` and the `__Host-` prefix on HTTPS.
  - Only a SHA-256 hash is stored.
  - Expires after 8 hours by default.
  - "Sign out everywhere" revokes all sessions.
- **CSRF.** Every state-changing request needs:
  - the per-session CSRF token in the `x-csrf-token` header (compared in constant time);
  - and either a matching `Origin` header or `Sec-Fetch-Site: same-origin`.
  - The cookie is also `SameSite=Strict`.
- **Authorisation.** Project-scoped roles (`OWNER`, `MAINTAINER`) are checked on the server for every action (see [ARCHITECTURE.md](ARCHITECTURE.md#authorisation-model)).
  - Object ids are always resolved and checked against the caller.
  - Inaccessible submissions return 404 (IDOR protection).
  - Members of a funding project cannot submit for its bounty.
- **Transaction verification.** Wallet transactions reported to `/api/tx/track` must come from the signed-in address and target the expected contract and function. They must also refer to the same commitment.
- **Input validation.** Every request body is parsed with a strict Zod schema:
  - unknown fields are rejected, preventing mass assignment;
  - lengths, formats, amounts and deadlines are bounded;
  - control characters are rejected;
  - only `application/json` is accepted, and bodies are capped at 16 KB;
  - prototype keys (`__proto__`, `constructor`, `prototype`) are dropped while parsing.
- **Injection.** All database access goes through Prisma with parameters; there is no string-built SQL. React escapes all rendered text, and no `dangerouslySetInnerHTML` is used.
- **SSRF and URL safety.** Pull request references must be HTTPS GitHub pull requests, GitLab merge requests, or `SIM-PR-<n>`. The server never fetches user-supplied URLs.
- **Rate limiting.** Fixed-window limits are stored in PostgreSQL, applied per IP and per user. A global bucket (25 times the per-IP limit) sits behind them.

  | Group | Limit per minute |
  | --- | --- |
  | Sign-in | 10 |
  | Release events | 5 |
  | Other changes | 40 |
  | Reads | 240 |
  | Demo actions | 60 |

- **Webhook.** `/api/webhooks/release` requires an HMAC SHA-256 signature (`X-Hub-Signature-256`, constant-time comparison) and a delivery id. The delivery id is used as an idempotency key.
- **Headers:**
  - per-request nonce Content-Security-Policy with `strict-dynamic`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'` and `form-action 'self'`;
  - `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy` and `Permissions-Policy`;
  - HSTS when served over HTTPS;
  - no `X-Powered-By`.
- **Errors and logging.** Clients receive generic messages with a request id. Server logs contain a one-line summary and never request bodies, cookies, session tokens, private keys or connection strings.
- **Demo Mode isolation:**
  - Demo identities, the faucet, the probes and the reset endpoint exist only when `DEMO_MODE=true`, the chain id is 31337 and `APP_URL` is localhost. Otherwise they return 404.
  - Demo sessions are rejected when Demo Mode is off.
  - Demo addresses cannot sign in through SIWE.
  - The reset only reverts the local Hardhat snapshot.
- **Configuration.** The environment is validated at startup. The app refuses to start with a development mnemonic on a non-local chain, or with Demo Mode on a non-local chain.

### Secrets

- `npm run setup` generates local secrets randomly and writes them only to `.env`, which is ignored by git. Values are never printed.
- No private key, password or API key is stored in the source code.
- Local Hardhat keys come from a random mnemonic in `.env`. They are disposable and must never be used on a public network.
- Testnet and production keys must come from the environment or a secret manager (see [DEPLOYMENT.md](DEPLOYMENT.md)).

## Known limitations

These are tracked in [THREAT_MODEL.md](THREAT_MODEL.md):

- **The event adapter is a trusted role.** A compromised adapter key could activate matching commitments early, but cannot move funds. Maintainers are also trusted to approve honestly.
- **Client IP needs a trusted proxy.** Without a reverse proxy that sets `X-Forwarded-For`, per-IP limits can be bypassed by spoofing the header. The global bucket and per-user limits still apply.
- **The CSP allows inline styles.** `style-src` includes `'unsafe-inline'` for SVG geometry. Scripts remain nonce-only.
- **Hardhat dependency advisory.** The Hardhat toolchain depends on `zod` 3.x, which has a published advisory (GHSA-mrhx-c7xc-m3w5) with no 3.x fix. It is used only to validate local configuration during development and is not part of the web app.
- **Contracts are unaudited.** Slither reports only low-severity timestamp comparisons, which are acceptable for deadlines measured in minutes to days.
