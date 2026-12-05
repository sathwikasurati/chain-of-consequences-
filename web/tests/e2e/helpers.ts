import type { Page } from "@playwright/test";

/** Collects console errors, page errors and CSP violations for a page. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

export const PAGES = ["/", "/overview", "/ecosystem", "/commitments", "/commitments/new", "/activity", "/demo", "/privacy", "/terms", "/team"];

/** Navigates and waits until React has hydrated, so clicks reach their handlers. */
export async function gotoReady(page: Page, path: string) {
  const res = await page.goto(path);
  await page.locator("html[data-hydrated='true']").waitFor({ state: "attached", timeout: 60_000 });
  return res;
}
