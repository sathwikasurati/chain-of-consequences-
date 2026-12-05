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
  return isAbsolute(p) ? p : resolve(repoRoot(), p);
}
