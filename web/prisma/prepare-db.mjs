import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const webRoot = resolve(import.meta.dirname, "..");
const hasDb = Boolean(process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED);

if (process.env.VERCEL !== "1" && process.env.PRISMA_MIGRATE_ON_BUILD !== "1") {
  process.exit(0);
}

if (!hasDb) {
  console.log("[prepare-db] No DATABASE_URL configured; skipping migrations and seed.");
  process.exit(0);
}

const bin = (name) => resolve(webRoot, "node_modules", ".bin", process.platform === "win32" ? `${name}.cmd` : name);

console.log("[prepare-db] Applying pending Prisma migrations...");
execFileSync(bin("prisma"), ["migrate", "deploy"], { cwd: webRoot, stdio: "inherit" });

console.log("[prepare-db] Seeding projects and dependency graph...");
execFileSync(bin("tsx"), ["prisma/seed.ts"], { cwd: webRoot, stdio: "inherit" });

console.log("[prepare-db] Database ready.");
