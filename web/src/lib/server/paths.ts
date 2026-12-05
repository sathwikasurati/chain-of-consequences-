import "server-only";
import { isAbsolute, resolve } from "node:path";
import { existsSync } from "node:fs";

/** Repository root: the web app runs from <root>/web. */
export function repoRoot(): string {
  const cwd = process.cwd();
  return existsSync(resolve(cwd, "..", "config", "personas.json")) ? resolve(cwd, "..") : cwd;
}

export function fromRoot(p: string): string {
  return isAbsolute(p) ? p : resolve(repoRoot(), p);
}
