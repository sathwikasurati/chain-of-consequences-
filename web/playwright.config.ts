import { defineConfig, devices } from "@playwright/test";

// Runs against the already-running local stack (node scripts/dev.mjs).
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-results.json" }]],
  use: { baseURL: process.env.COC_BASE_URL ?? "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: /demo-flow/ },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: /demo-flow/ },
  ],
});
