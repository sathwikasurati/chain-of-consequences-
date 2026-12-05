import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gotoReady, PAGES, watchErrors } from "./helpers";

test("landing page headline and calls to action", async ({ page }) => {
  await gotoReady(page, "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("When one project changes, the ecosystem responds.");
  await expect(page.getByRole("link", { name: "Explore Demo" })).toHaveAttribute("href", "/demo");
  await expect(page.getByRole("link", { name: "Open Dashboard" }).first()).toHaveAttribute("href", "/overview");
});

test("primary navigation has exactly the four sections", async ({ page }) => {
  await gotoReady(page, "/overview");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link")).toHaveText(["Overview", "Ecosystem", "Commitments", "Activity"]);
  for (const name of ["Ecosystem", "Commitments", "Activity", "Overview"]) {
    await nav.getByRole("link", { name }).click();
    await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`));
  }
});

test("every page loads without console errors or CSP violations", async ({ page }) => {
  const errors = watchErrors(page);
  for (const path of PAGES) {
    const res = await gotoReady(page, path);
    expect(res?.status(), path).toBe(200);
    await page.waitForLoadState("networkidle");
  }
  const notFound = await gotoReady(page, "/does-not-exist");
  expect(notFound?.status()).toBe(404);
  expect(errors.filter((e) => !/404/.test(e)), errors.join("\n")).toEqual([]);
});

test("the Chocolate Chain mini-game plays through all six stages", async ({ page }) => {
  await gotoReady(page, "/");
  await expect(page.getByText("Learn by Playing", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Understand how one action can start a chain of consequences." })).toBeVisible();
  await page.getByRole("link", { name: "Try the Mini Demo" }).click();
  const game = page.locator("#chocolate-chain");
  await expect(game.getByText(/Interactive Educational Simulation/)).toBeVisible();
  for (const name of ["Continue", "Lock the Reward", "Report the Problem", "Fix the Chocolates", "Approve the Fix"]) {
    await game.getByRole("button", { name, exact: true }).click();
  }
  for (const name of ["Play Again", "See How This Relates to Blockchain", "Explore the Real Dashboard"]) {
    await expect(game.getByRole(name === "Explore the Real Dashboard" ? "link" : "button", { name })).toBeVisible();
  }
  await game.getByRole("button", { name: "See How This Relates to Blockchain" }).click();
  await expect(game.getByRole("table")).toBeVisible();
  await game.getByRole("button", { name: "Play Again" }).click();
  await expect(game.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
});

for (const width of [360, 768, 1024, 1440]) {
  test(`no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await gotoReady(page, path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
  });
}

test("mobile navigation opens from the menu button", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await gotoReady(page, "/overview");
  await page.locator("button[aria-controls='main-nav']").click();
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Activity" })).toBeVisible();
});

test("no serious or critical accessibility violations (axe)", async ({ page }) => {
  // Rows and panels fade in when data arrives; a re-render can restart the fade, and axe then
  // measures a half-transparent frame. Reduced motion (which the app honours) gives the same
  // final colours without the fade, so the contrast check is deterministic.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const report: string[] = [];
  for (const path of PAGES) {
    await gotoReady(page, path);
    await page.waitForLoadState("networkidle");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    for (const v of r.violations.filter((v) => v.impact === "serious" || v.impact === "critical")) {
      report.push(`${path}: ${v.id} (${v.impact}) ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    }
  }
  expect(report, report.join("\n")).toEqual([]);
});

test("respects prefers-reduced-motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, "/");
  const longest = await page.evaluate(() => {
    let max = 0;
    for (const el of Array.from(document.querySelectorAll("*"))) {
      const cs = getComputedStyle(el);
      for (const d of [cs.animationDuration, cs.transitionDuration].join(",").split(",")) max = Math.max(max, parseFloat(d) * (d.trim().endsWith("ms") ? 1 : 1000) || 0);
    }
    return max;
  });
  expect(longest).toBeLessThanOrEqual(1);
});

test("security headers are present on pages", async ({ page }) => {
  const res = await gotoReady(page, "/");
  const h = res!.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBeTruthy();
  expect(h["x-powered-by"]).toBeUndefined();
});
