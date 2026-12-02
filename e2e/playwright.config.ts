import { defineConfig, devices } from "@playwright/test";
import { defineBddConfig } from "playwright-bdd";
import * as dotenv from "dotenv";

dotenv.config();

const baseURL =
  process.env.BASE_URL ??
  process.env.CYPRESS_baseUrl ??
  process.env.E2E_BASE_URL ??
  "http://localhost:3000";

const bddTestDir = defineBddConfig({
  features: "features/**/*.feature",
  steps: "steps/**/*.ts",
});

export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [["html", { open: "never" }], ["github"]],
  use: {
    baseURL,
    // Public repo: CI artifacts are downloadable by any GitHub user. Traces record
    // request headers/tokens and videos capture typed MFA codes, so keep both off in
    // CI; they stay available for local debugging.
    trace: process.env.CI ? "off" : "on-first-retry",
    screenshot: "only-on-failure",
    video: process.env.CI ? "off" : "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      testDir: "./tests",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "bdd",
      testDir: bddTestDir,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
