import { defineConfig, devices } from "@playwright/test";
import { defineBddConfig } from "playwright-bdd";

import { baseURL, credentials, VIEWPORT } from "./playwright/env";

const isLocalBaseUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseURL);

/**
 * Scenarios that cannot run in this context are excluded (skipped, not failed):
 * - @sso: drives the real Keycloak/BC Services Card page, so it needs a deployed env.
 * - @loginAs<Kind>: real SSO logins; need the kind's credentials and a deployed env.
 */
const creds = credentials();
const LOGIN_TAGS: Record<string, { username?: string; password?: string }> = {
  "@loginAsEditor": creds.editor,
  "@loginAsAdmin": creds.admin,
  "@loginAsViewer": creds.viewer,
  "@loginAsBCeID": creds.bceid,
  "@loginAsBCSC": creds.bcsc,
};
const skipTags = [
  ...(isLocalBaseUrl ? ["@sso"] : []),
  ...Object.entries(LOGIN_TAGS)
    .filter(([, c]) => isLocalBaseUrl || !c.username || !c.password)
    .map(([tag]) => tag),
];
const grepInvert = skipTags.length
  ? new RegExp(skipTags.map((tag) => tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"))
  : undefined;

const bddTestDir = defineBddConfig({
  features: "features/**/*.feature",
  steps: "steps/**/*.ts",
});

export default defineConfig({
  globalSetup: "./playwright/auth/global-setup.ts",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // Keep workers at 1: the Silver route rate-limits per client IP (75 new TCP
  // connections / 150 HTTP requests per 3 s), so parallel workers would open
  // fresh contexts back-to-back and fail. connection-budget.ts still spaces
  // every page load / fresh context on deployed routes
  // (PW_MIN_LOAD_INTERVAL_MS overrides the interval).
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  outputDir: "test-results",
  use: {
    baseURL,
    viewport: VIEWPORT,
    ignoreHTTPSErrors: true,
    // Hard cap on any single action's actionability wait; without it a covered
    // or perpetually-re-rendering Carbon element can silently consume the
    // whole test timeout.
    actionTimeout: 20_000,
    trace: "off",
    video: "off",
    // Deliberate deviation from the nr-waste-plus baseline: this app's SSO uses
    // TOTP, and a failure screenshot taken mid-credential-entry can expose a
    // live 30 s replay code in public CI artifacts. Local runs keep them.
    screenshot: process.env.CI ? "off" : "only-on-failure",
  },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
    ...(process.env.CI ? [["github"] as ["github"]] : []),
    ["junit", { outputFile: "reports/playwright/junit.xml" }],
    ["json", { outputFile: "reports/playwright/results.json" }],
    ["playwright-timeline-reporter", { outputFile: "reports/playwright/timeline.html" }],
    ["./playwright/reporters/quality/reporter.ts"],
    ...(process.env.CI ? [["blob"] as ["blob"]] : []),
  ],
  projects: [
    {
      name: "bdd",
      testDir: bddTestDir,
      grepInvert,
      use: { ...devices["Desktop Chrome"], viewport: VIEWPORT },
    },
  ],
});
