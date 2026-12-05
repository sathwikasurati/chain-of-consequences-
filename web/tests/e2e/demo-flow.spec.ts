import { expect, test } from "@playwright/test";
import { gotoReady, watchErrors } from "./helpers";

// Drives the guided Demo Mode end to end through the UI. Every step sends a real
// transaction to the local Hardhat chain. Resets the LOCAL demo first.
test("guided demo completes the whole chain reaction on-chain", async ({ page }) => {
  const errors = watchErrors(page);
  await gotoReady(page, "/demo");
  await expect(page.getByRole("heading", { name: "Scenario" })).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByText("Developer tools (local chain only)").click();
  await page.getByRole("button", { name: "Reset local demo" }).click();
  await expect(page.getByText("Local demo reset to the freshly deployed state.")).toBeVisible();

  for (let i = 0; i < 12; i++) {
    const run = page.getByRole("button", { name: "Run step" });
    if (!(await run.count())) break;
    await expect(run).toBeEnabled();
    await run.click();
    // A step is only marked done after its transaction is confirmed and indexed.
    await expect(page.getByRole("button", { name: "Run step" }).or(page.getByText("The chain reaction is complete."))).toBeEnabled({ timeout: 60_000 });
    await expect(page.locator('.alert-error[role="alert"]')).toHaveCount(0);
  }
  await expect(page.getByText("The chain reaction is complete.")).toBeVisible();
  await expect(page.locator('.demo-step[data-state="done"]')).toHaveCount(await page.locator(".demo-step").count());
  await expect(page.getByText(/Last confirmed transaction/)).toBeVisible();

  // Invalid actions are rejected by the API and by the contract.
  await page.getByRole("button", { name: "Execute Project B's commitment again" }).click();
  await expect(page.getByText(/InvalidStatus/).first()).toBeVisible();

  // The activity history shows the executed commitment.
  await page.getByRole("link", { name: "See the full execution history" }).click();
  await expect(page).toHaveURL(/\/activity/);
  await expect(page.getByText("Bounty executed", { exact: true }).first()).toBeVisible();
  expect(errors, errors.join("\n")).toEqual([]);
});
