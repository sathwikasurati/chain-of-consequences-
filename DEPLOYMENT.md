# Deployment

| Target | Status |
| --- | --- |
| Local (Hardhat chain + embedded PostgreSQL) | **Working and tested.** `start-local.ps1` or `npm run start:local` |
| Local production build | **Working and tested.** `npm run start:local:prod` |
| Sepolia testnet + hosted web app | **Prepared, not performed.** Needs credentials, a domain and hosting that the team must provide (see below) |
| Ethereum mainnet / real funds | **Not supported.** Out of scope for this MVP; needs an independent audit first |

## 1. Local

See the [README](README.md#quick-start-local). Summary:

```bash
npm ci && npm ci --prefix contracts && npm ci --prefix web
npm run setup
npm run start:local          # development server
npm run start:local:prod     # optimised production build (next build + next start)
```

Other options for `node scripts/dev.mjs`:

- `--no-web` starts only PostgreSQL and the chain, so you can run `next start` yourself in `web/`.
- `--db-only` starts only PostgreSQL.

Local data:

| Item | Location | Survives a restart? |
| --- | --- | --- |
| PostgreSQL data | `.local/pgdata` | Yes |
| Local chain | in memory | No. Contracts are redeployed and chain-linked database records are cleared; users and projects are kept |
| Deployment record | `deployments/31337.json` | Rewritten on each deployment |

To wipe everything, stop the stack and delete `.local/` and `deployments/31337.json`.

## 2. Public testnet (Sepolia): what is needed

Nothing has been deployed publicly. A Sepolia deployment needs the following. **None of these are in this repository and they must not be shared through chat or committed**:

1. **Accounts:**
   - **Deployer and contract owner:** a freshly created wallet funded with Sepolia test ETH. Ideally use a hardware wallet or Safe for ownership afterwards.
   - **Event adapter:** a separate fresh wallet with a little Sepolia ETH. Its private key is needed by the web server.
   - **Project owners:** the addresses that will own Library A, Project B and Project C.
2. **An RPC endpoint** for Sepolia from a provider of your choice.
3. **Hosting:**
   - a Node.js 22+ host for the Next.js server;
   - a managed PostgreSQL database with TLS;
   - a domain with HTTPS;
   - a reverse proxy or platform that **overwrites `X-Forwarded-For`** with the real client address.
4. **Legal pages.** The Privacy and Terms pages describe the local MVP. They need the operator's real details before a public launch. Placeholders have deliberately not been invented.

### Deploy the contracts

Put the variables in a file outside the repository, or in your shell. Never put them in `.env.example` or in git.

```bash
# variables: SEPOLIA_RPC_URL, SEPOLIA_DEPLOYER_PRIVATE_KEY, SEPOLIA_EVENT_ADAPTER_ADDRESS,
#            PROJECT_LIBRARY_A_OWNER, PROJECT_B_OWNER, PROJECT_C_OWNER
cd contracts
npm run compile
node --env-file=/secure/path/sepolia.env scripts/deploy.mjs --network sepolia
```

The script:
- deploys `TestBountyToken` (a test token with no value) and `CommitmentRegistry`;
- registers the three projects and allows the event adapter;
- gives the Project B and Project C owners test tokens;
- writes `deployments/11155111.json`, which contains addresses only and never keys.

Commit or ship that file with the web app.

### Configure the web app

Set these as environment variables or secrets on the host:

```
APP_URL=https://<your-domain>
DATABASE_URL=postgresql://<user>:<password>@<host>:5432/<db>?sslmode=require
CHAIN_ID=11155111
RPC_URL=<your Sepolia RPC URL>
DEPLOYMENT_FILE=deployments/11155111.json
EVENT_ADAPTER_PRIVATE_KEY=<adapter key, from a secret manager>
WEBHOOK_SECRET=<at least 32 random characters>
DEMO_MODE=false
EXPLORER_URL=https://sepolia.etherscan.io
SESSION_TTL_HOURS=8
```

The server refuses to start if any of these hold:
- `DEMO_MODE=true` is set off the local chain;
- `COC_DEV_MNEMONIC` is set off the local chain;
- `APP_URL` is not HTTPS (outside localhost);
- `EVENT_ADAPTER_PRIVATE_KEY` is missing for a public network.

Then build and run:

```bash
cd web
npm ci
npx prisma generate
npx prisma migrate deploy
SEED_MAINTAINERS="project-b:0x...,project-c:0x..." npx tsx prisma/seed.ts
# Seeds the projects and dependency graph. Each on-chain project owner from the deployment
# record gets the OWNER and MAINTAINER roles; SEED_MAINTAINERS adds further maintainers.
# Demo identities are only created for the local chain.
npm run build
npm start
```

### Before a public launch

- Move contract ownership to a multisig (`transferOwnership`, then `acceptOwnership`).
- Rotate any key that has ever been on a developer machine.
- Point the release webhook (`/api/webhooks/release`) at the real repository, with the shared `WEBHOOK_SECRET`.
- Re-run the validation suite (contracts, API, end-to-end, ZAP against the deployed URL) and update [VALIDATION_REPORT.md](VALIDATION_REPORT.md).
- Commission an independent review of the contracts before they ever hold value.

## Current deployment

| Field | Value |
| --- | --- |
| Public URL | None. Not deployed publicly |
| Testnet contracts | None. Not deployed (no credentials provided) |
| Local URL | http://localhost:3000 |
| Local chain | Hardhat, chain id 31337, RPC http://127.0.0.1:8545 |
| Local contract addresses | Written to `deployments/31337.json` at each start; they depend on the random local mnemonic |
