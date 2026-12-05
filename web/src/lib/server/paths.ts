import "server-only";
import { isAbsolute, resolve } from "node:path";
import { existsSync } from "node:fs";

/** Repository root: the web app runs from <root>/web, or standalone in serverless deployments. */
export function repoRoot(): string {
  const cwd = process.cwd();
  if (existsSync(resolve(cwd, "..", "config", "personas.json"))) return resolve(cwd, "..");
  if (existsSync(resolve(cwd, "config", "personas.json"))) return cwd;
  if (existsSync(resolve(cwd, "..", "package.json")) && existsSync(resolve(cwd, "package.json"))) return resolve(cwd, "..");
  return cwd;
}

export function fromRoot(p: string): string {
  if (isAbsolute(p)) return p;
  const fromRepo = resolve(repoRoot(), p);
  if (existsSync(fromRepo)) return fromRepo;
  const fromCwd = resolve(process.cwd(), p);
  return existsSync(fromCwd) ? fromCwd : fromRepo;
}
