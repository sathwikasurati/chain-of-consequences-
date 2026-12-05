#!/usr/bin/env node
// One-command local stack:
//   1. local PostgreSQL (embedded-postgres, data in .local/pgdata, bound to 127.0.0.1)
//      - reused if this project's PostgreSQL is already running
//   2. local Hardhat chain on 127.0.0.1:8545 (reused if already running)
//   3. contract deployment (reused if the recorded contract still exists on the chain)
//   4. database migrations + seed
//   5. Next.js web app (port 3000, or the next free port; reused if this project's app already answers)
//   6. health check, then prints the URL (and opens it with --open)
//
// Usage: node scripts/dev.mjs [--production] [--no-web] [--db-only] [--open]
//
// Services started by this run are stopped on Ctrl+C or on any startup failure.
// Services that were already running before this run are left running (use STOP_PROJECT.ps1).
// Database data in .local/pgdata is never deleted.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import EmbeddedPostgres from "embedded-postgres";
import { createPublicClient, http } from "viem";

const root = resolve(import.meta.dirname, "..");
const production = process.argv.includes("--production");
const noWeb = process.argv.includes("--no-web");
const dbOnly = process.argv.includes("--db-only");
const openBrowser = process.argv.includes("--open");
const isWin = process.platform === "win32";
const dataDir = resolve(root, ".local", "pgdata");
const pidFile = resolve(dataDir, "postmaster.pid");
const runFile = resolve(root, ".local", "run.json");
const children = [];
const owned = { postgres: false, chain: false, web: false }; // started by this run
const started = { postgres: false, chain: false, web: false }; // in use by this run (started or reused)
let pg;
let stage = "initialisation";
let shuttingDown = false;
let webUrl = null;

function log(msg) {
  console.log(`[coc] ${msg}`);
}

// ---------------------------------------------------------------------------
// Error reporting that never crashes and never prints secret values.
// ---------------------------------------------------------------------------
let secrets = [];
function redact(text) {
  let out = String(text);
  for (const s of secrets) out = out.split(s).join("[redacted]");
  // Any connection string credentials, even ones we do not know about.
  return out.replace(/(postgres(?:ql)?:\/\/[^:\s/@]+:)[^@\s]+@/gi, "$1[redacted]@");
}

/** Turns any thrown or rejected value (Error, string, null, undefined, object) into readable text. */
function describeError(e, depth = 0) {
  if (e === undefined) return "a step failed without giving a reason (rejected with no error value)";
  if (e === null) return "a step failed without giving a reason (rejected with null)";
  if (typeof e === "string") return e;
  if (e instanceof Error) {
    let msg = e.message || e.name || "Error";
    if (e.code) msg += ` [${e.code}]`;
    if (e instanceof AggregateError && Array.isArray(e.errors)) {
      msg += e.errors.slice(0, 5).map((x) => `\n    - ${describeError(x, depth + 1)}`).join("");
    }
    if (e.cause !== undefined && depth < 4) msg += `\n  caused by: ${describeError(e.cause, depth + 1)}`;
    return msg;
  }
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

const HINTS = {
  "PostgreSQL startup":
    "Another PostgreSQL may be using .local/pgdata or the port. Run .\\STOP_PROJECT.ps1, then start again. Data in .local/pgdata is kept.",
  "local chain startup": "Port 8545 may be used by another program. Run .\\STOP_PROJECT.ps1 or free the port, then start again.",
  "contract deployment": "Check the contract compiler output above. 'npm ci --prefix contracts' repairs missing Hardhat dependencies.",
  "database migration": "Check the Prisma output above. 'npm ci --prefix web' repairs missing Prisma dependencies.",
  "web app startup": "Check the [web] output above. 'npm ci --prefix web' repairs missing web dependencies.",
};

function fail(e) {
  console.error(`[coc] Startup failed during ${stage}: ${redact(describeError(e))}`);
  if (HINTS[stage]) console.error(`[coc] Hint: ${HINTS[stage]}`);
  return shutdown(1);
}

process.on("unhandledRejection", (e) => {
  if (!shuttingDown) fail(e);
});
process.on("uncaughtException", (e) => {
  if (!shuttingDown) fail(e);
});

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------
if (!existsSync(resolve(root, ".env"))) {
  log("No .env found. Creating one with fresh local secrets.");
  spawnSync(process.execPath, [resolve(root, "scripts", "setup.mjs")], { stdio: "inherit" });
}
process.loadEnvFile(resolve(root, ".env"));
const env = { ...process.env };
{
  let dbPass = "";
  try {
    dbPass = decodeURIComponent(new URL(env.DATABASE_URL).password);
  } catch {}
  secrets = [env.LOCAL_PG_ADMIN_PASSWORD, dbPass, env.COC_DEV_MNEMONIC, env.WEBHOOK_SECRET, env.EVENT_ADAPTER_PRIVATE_KEY]
    .filter((s) => typeof s === "string" && s.length >= 8);
}

/** Resolves a locally installed package's CLI entry point so it can run with node, no shell. */
function bin(dir, pkg, name = pkg) {
  const pkgDir = resolve(root, dir, "node_modules", pkg);
  const manifest = resolve(pkgDir, "package.json");
  if (!existsSync(manifest)) {
    throw new Error(`${dir}/node_modules/${pkg} is missing. Run: npm ci --prefix ${dir}`);
  }
  const json = JSON.parse(readFileSync(manifest, "utf8"));
  const rel = typeof json.bin === "string" ? json.bin : json.bin[name];
  return resolve(pkgDir, rel);
}
const tool = {
  hardhat: () => bin("contracts", "hardhat"),
  prisma: () => bin("web", "prisma"),
  tsx: () => bin("web", "tsx"),
  next: () => bin("web", "next"),
};

function run(script, args, cwd, extraEnv = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd, env: { ...env, ...extraEnv }, stdio: "inherit" });
  if (r.error) throw new Error(`could not run ${script}`, { cause: r.error });
  if (r.status !== 0) {
    throw new Error(`${script.split(/[\\/]/).slice(-3).join("/")} ${args.join(" ")} failed (exit ${r.status ?? r.signal})`);
  }
}

function killTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (isWin) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

function start(name, script, args, cwd, { filter, extraEnv = {} } = {}) {
  const child = spawn(process.execPath, [script, ...args], { cwd, env: { ...env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (line) => {
      // Never echo private keys, even disposable development ones.
      if (/private key/i.test(line)) return;
      if (filter && !filter(line)) return;
      console.log(`[${name}] ${redact(line)}`);
    });
  }
  child.on("error", (e) => {
    if (!shuttingDown) fail(new Error(`${name} could not be started`, { cause: e }));
  });
  child.on("exit", (code, signal) => {
    // On Ctrl+C every process in the console receives the signal; give our own
    // SIGINT handler a moment so a normal stop is not reported as a crash.
    setTimeout(() => {
      if (!shuttingDown) {
        log(`${name} exited unexpectedly (code ${code ?? signal}). Stopping the services started by this run.`);
        shutdown(1);
      }
    }, 500);
  });
  return child;
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((r) => setTimeout(r, ms))]);
}

// ---------------------------------------------------------------------------
// Shutdown
// ---------------------------------------------------------------------------
async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  // Never hang: force exit if a step below does not finish.
  setTimeout(() => process.exit(code), 60_000);
  if (children.length || owned.postgres) log("Stopping the services started by this run...");
  for (const c of [...children].reverse()) killTree(c);
  if (owned.postgres) await stopPostgres();
  const reused = Object.entries(owned).filter(([k, v]) => !v && started[k]).map(([k]) => k);
  if (reused.length) log(`Left running (they were already running before this run): ${reused.join(", ")}. Use .\\STOP_PROJECT.ps1 to stop them.`);
  removeRunFile();
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("SIGHUP", () => shutdown(0)); // console window closed (Windows) or terminal hang-up
if (isWin) process.on("SIGBREAK", () => shutdown(0));

// ---------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------
function pgBinary(name) {
  const plat = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform] ?? process.platform;
  return resolve(root, "node_modules", "@embedded-postgres", `${plat}-${process.arch}`, "native", "bin", isWin ? `${name}.exe` : name);
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

function processName(pid) {
  if (!isWin) return processAlive(pid) ? "unknown" : null;
  const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8" });
  const m = /^"([^"]+)"/.exec((r.stdout ?? "").trim());
  return m ? m[1].toLowerCase() : null;
}

/** Inspects .local/pgdata/postmaster.pid: "none", "running" (this project's server is up) or "stale". */
function inspectPidFile() {
  if (!existsSync(pidFile)) return { state: "none" };
  const lines = readFileSync(pidFile, "utf8").split(/\r?\n/);
  const pid = Number.parseInt(lines[0], 10);
  const port = Number.parseInt(lines[3], 10);
  const name = processName(pid);
  if (name && (name.startsWith("postgres") || name === "unknown")) return { state: "running", pid, port };
  return { state: "stale", pid };
}

function tcpOpen(port, host) {
  return new Promise((done) => {
    const s = connect({ port, host });
    s.setTimeout(1000);
    s.once("connect", () => { s.destroy(); done(true); });
    s.once("error", () => done(false));
    s.once("timeout", () => { s.destroy(); done(false); });
  });
}

async function stopPostgres() {
  const pgCtl = pgBinary("pg_ctl");
  if (existsSync(pgCtl)) {
    // Graceful "fast" shutdown: finishes cleanly, so the next start needs no crash recovery.
    const r = spawnSync(pgCtl, ["stop", "-D", dataDir, "-m", "fast", "-w", "-t", "30"], { stdio: "ignore", timeout: 40_000 });
    if (r.status === 0 || !existsSync(pidFile)) {
      log("PostgreSQL stopped cleanly.");
      return;
    }
  }
  // Fallback: the library's own stop (forceful on Windows).
  try {
    await withTimeout(pg.stop(), 10_000);
    log("PostgreSQL stopped.");
  } catch (e) {
    console.error(`[coc] Could not stop PostgreSQL: ${redact(describeError(e))}`);
  }
}

async function startDatabase() {
  stage = "PostgreSQL startup";
  const url = new URL(env.DATABASE_URL);
  const port = Number(env.LOCAL_PG_PORT ?? url.port);
  mkdirSync(resolve(root, ".local"), { recursive: true });
  if (!existsSync(pgBinary("postgres"))) {
    throw new Error(`PostgreSQL binaries are missing (${pgBinary("postgres")}). Run: npm ci`);
  }
  const fresh = !existsSync(resolve(dataDir, "PG_VERSION"));
  const pgLog = []; // recent server messages, shown if startup fails
  pg = new EmbeddedPostgres({
    databaseDir: dataDir, user: "postgres", password: env.LOCAL_PG_ADMIN_PASSWORD, port, persistent: true,
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: (m) => {
      const text = String(m).trim();
      if (!text) return;
      pgLog.push(...text.split(/\r?\n/));
      if (pgLog.length > 40) pgLog.splice(0, pgLog.length - 40);
      if (process.env.COC_DEBUG_PG) console.log(`[postgres] ${redact(text)}`);
    },
    onError: (e) => console.error(`[postgres] ${redact(describeError(e)).trim()}`),
  });
  if (fresh) {
    log("Initialising local PostgreSQL cluster (first run only)...");
    await pg.initialise();
  }

  const existing = inspectPidFile();
  if (existing.state === "running") {
    if (existing.port && existing.port !== port) {
      throw new Error(`This project's PostgreSQL is already running (PID ${existing.pid}) but on port ${existing.port}, not ${port}. Run .\\STOP_PROJECT.ps1 first.`);
    }
    if (!(await tcpOpen(port, "127.0.0.1"))) {
      throw new Error(`PostgreSQL PID ${existing.pid} holds .local/pgdata but is not accepting connections on port ${port}. Run .\\STOP_PROJECT.ps1 first.`);
    }
    log(`Reusing this project's PostgreSQL that is already running (PID ${existing.pid}, port ${port}).`);
  } else {
    if (existing.state === "stale") {
      // A hard stop can leave postmaster.pid behind; the PID in it no longer belongs to PostgreSQL.
      unlinkSync(pidFile);
      log("Removed a stale PostgreSQL lock file from a previous run (its process no longer exists).");
    }
    if (await tcpOpen(port, "127.0.0.1")) {
      throw new Error(`Port ${port} is already used by another program, so this project's PostgreSQL cannot start. Free the port or change LOCAL_PG_PORT and DATABASE_URL in .env.`);
    }
    try {
      await pg.start();
    } catch (e) {
      const detail = pgLog.filter((l) => /FATAL|PANIC|ERROR|could not|HINT|DETAIL/i.test(l)).slice(-8);
      throw new Error(
        `PostgreSQL exited before it was ready.${detail.length ? `\n  PostgreSQL said:\n    ${detail.join("\n    ")}` : ""}`,
        e === undefined ? undefined : { cause: e },
      );
    }
    owned.postgres = true;
    pg.process?.on("exit", (code) => {
      setTimeout(() => {
        if (!shuttingDown) {
          log(`PostgreSQL exited unexpectedly (code ${code}). Stopping.`);
          owned.postgres = false;
          shutdown(1);
        }
      }, 500);
    });
  }
  started.postgres = true;

  const admin = pg.getPgClient();
  await admin.connect();
  try {
    const appUser = decodeURIComponent(url.username);
    const appPass = decodeURIComponent(url.password);
    const dbName = url.pathname.slice(1);
    if (!/^[a-z_][a-z0-9_]*$/.test(appUser) || !/^[a-z_][a-z0-9_]*$/.test(dbName)) {
      throw new Error("DATABASE_URL user and database names must be simple identifiers.");
    }
    const role = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [appUser]);
    // Identifiers are validated above; the password is passed as a quoted literal via format().
    const pwSql = (await admin.query("SELECT format('%L', $1::text) AS p", [appPass])).rows[0].p;
    if (role.rowCount === 0) {
      await admin.query(`CREATE ROLE ${appUser} LOGIN NOSUPERUSER NOCREATEROLE CREATEDB PASSWORD ${pwSql}`);
    } else {
      await admin.query(`ALTER ROLE ${appUser} WITH LOGIN NOSUPERUSER NOCREATEROLE PASSWORD ${pwSql}`);
    }
    const db = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (db.rowCount === 0) await admin.query(`CREATE DATABASE ${dbName} OWNER ${appUser}`);
    await admin.query(`REVOKE ALL ON DATABASE ${dbName} FROM PUBLIC`);
    log(`PostgreSQL ready on 127.0.0.1:${port} (database ${dbName}, role ${appUser}).`);
  } finally {
    await admin.end().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Chain and contracts
// ---------------------------------------------------------------------------
async function rpcUp(client) {
  try {
    return (await client.getChainId()) === Number(env.CHAIN_ID ?? 31337);
  } catch {
    return false;
  }
}

async function startChain() {
  stage = "local chain startup";
  const client = createPublicClient({ transport: http(env.RPC_URL), cacheTime: 0 });
  const rpcPort = Number(new URL(env.RPC_URL).port || 8545);
  if (await rpcUp(client)) {
    log(`Reusing the local chain already running at ${env.RPC_URL}.`);
    started.chain = true;
    return client;
  }
  if (await tcpOpen(rpcPort, "127.0.0.1")) {
    throw new Error(`Port ${rpcPort} is in use by a program that is not a chain with id ${env.CHAIN_ID}.`);
  }
  log("Starting local Hardhat chain...");
  start("chain", tool.hardhat(), ["node", "--hostname", "127.0.0.1", "--port", String(rpcPort)],
    resolve(root, "contracts"), { filter: (l) => !/^Account #|^\s*$|eth_|WARNING: These accounts/.test(l) });
  owned.chain = started.chain = true;
  for (let i = 0; i < 120; i++) {
    if (await rpcUp(client)) {
      log("Local chain ready.");
      return client;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Local chain did not answer within 60 seconds.");
}

async function ensureDeployment(client) {
  stage = "contract deployment";
  const file = resolve(root, env.DEPLOYMENT_FILE);
  if (existsSync(file)) {
    const d = JSON.parse(readFileSync(file, "utf8"));
    const code = await client.getCode({ address: d.registry }).catch(() => undefined);
    if (code && code !== "0x") {
      log(`Reusing deployed CommitmentRegistry at ${d.registry}.`);
      return false;
    }
  }
  log("Compiling and deploying contracts to the local chain...");
  run(tool.hardhat(), ["build"], resolve(root, "contracts"));
  run(resolve(root, "contracts", "scripts", "deploy.mjs"), [], resolve(root, "contracts"));
  run(resolve(root, "scripts", "export-abi.mjs"), [], root);
  return true;
}

// ---------------------------------------------------------------------------
// Web app
// ---------------------------------------------------------------------------
async function portBusy(port) {
  return (await tcpOpen(port, "127.0.0.1")) || (await tcpOpen(port, "::1"));
}

async function health(url) {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5000) });
    const body = await res.json();
    return body && "database" in body && "chain" in body && "contract" in body ? body : null;
  } catch {
    return null;
  }
}

function healthy(h) {
  return h && h.database === "ok" && h.chain?.status === "ok" && h.contract === "ok";
}

async function startWeb() {
  stage = "web app startup";
  const web = resolve(root, "web");
  const configured = new URL(env.APP_URL);
  let port = Number(configured.port || 3000);
  if (await portBusy(port)) {
    const h = await health(`http://localhost:${port}`);
    if (h) {
      webUrl = `http://localhost:${port}`;
      started.web = true;
      log(`This project's web app is already running at ${webUrl}. Reusing it.`);
      return;
    }
    const from = port;
    while (port < from + 20 && (await portBusy(port))) port++;
    if (await portBusy(port)) throw new Error(`Ports ${from} to ${port} are all in use.`);
    log(`Port ${from} is used by another program. Using port ${port} instead.`);
  }
  webUrl = `http://localhost:${port}`;
  // The app checks request origins and SIWE domains against APP_URL, so it must match the real port.
  const extraEnv = { APP_URL: webUrl, PORT: String(port) };
  if (production) {
    run(tool.next(), ["build"], web, extraEnv);
    start("web", tool.next(), ["start", "--port", String(port), "--hostname", "localhost"], web, { extraEnv });
  } else {
    start("web", tool.next(), ["dev", "--port", String(port), "--hostname", "localhost"], web, { extraEnv });
  }
  owned.web = started.web = true;
}

async function waitForHealth() {
  stage = "health check";
  log(`Waiting for ${webUrl} to answer (the first page compile can take a minute)...`);
  let last = null;
  for (let i = 0; i < 150; i++) {
    if (shuttingDown) return;
    last = await health(webUrl);
    if (healthy(last)) return last;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`The web app did not report healthy within 5 minutes. Last health response: ${JSON.stringify(last)}`);
}

function writeRunFile() {
  const data = {
    orchestratorPid: process.pid,
    startedAt: new Date().toISOString(),
    url: webUrl,
    mode: production ? "production" : "development",
    owned,
    childPids: children.map((c) => c.pid),
  };
  writeFileSync(runFile, JSON.stringify(data, null, 2));
}

function removeRunFile() {
  try {
    if (existsSync(runFile) && JSON.parse(readFileSync(runFile, "utf8")).orchestratorPid === process.pid) unlinkSync(runFile);
  } catch {}
}

function open(url) {
  if (isWin) spawn("rundll32", ["url.dll,FileProtocolHandler", url], { stdio: "ignore", detached: true }).unref();
  else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { stdio: "ignore", detached: true }).unref();
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  // A second start while this project's stack is already running just points at it.
  if (existsSync(runFile)) {
    try {
      const prev = JSON.parse(readFileSync(runFile, "utf8"));
      if (prev.orchestratorPid !== process.pid && processName(prev.orchestratorPid)?.startsWith("node")) {
        const h = prev.url ? await health(prev.url) : null;
        if (healthy(h)) {
          log(`Chain of Consequences is already running at ${prev.url} (orchestrator PID ${prev.orchestratorPid}).`);
          log("Nothing new was started. Use .\\STOP_PROJECT.ps1 to stop it.");
          if (openBrowser) open(prev.url);
          process.exit(0);
        }
      }
    } catch {}
  }

  await startDatabase();
  if (dbOnly) {
    log("Database only (--db-only). Press Ctrl+C to stop.");
    return;
  }
  const client = await startChain();
  const freshChain = await ensureDeployment(client);
  stage = "database migration";
  const web = resolve(root, "web");
  run(tool.prisma(), ["generate"], web);
  run(tool.prisma(), ["migrate", "deploy"], web);
  stage = "database seed";
  run(tool.tsx(), ["prisma/seed.ts"], web, { COC_FRESH_CHAIN: freshChain ? "1" : "0" });
  if (noWeb) {
    log("Stack ready (web server not started because of --no-web). Press Ctrl+C to stop.");
    writeRunFile();
    return;
  }
  await startWeb();
  writeRunFile();
  const h = await waitForHealth();
  if (!h) return;
  stage = "running";
  log("------------------------------------------------------------");
  log(`READY: ${webUrl}`);
  log(`  database ${h.database} | chain ${h.chain.status} (block ${h.chain.block}) | contracts ${h.contract}`);
  log("  Press Ctrl+C to stop everything this run started.");
  log("------------------------------------------------------------");
  if (openBrowser) open(webUrl);
}

try {
  await main();
} catch (e) {
  await fail(e);
}
