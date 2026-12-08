import { defineConfig, devices } from "@playwright/test";
import { defineBddConfig } from "playwright-bdd";
import * as dotenv from "dotenv";

import { credentials } from "./playwright/env";

dotenv.config();

const baseURL =
  process.env.BASE_URL ??
  process.env.E2E_BASE_URL ??
  "http://localhost:3000";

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
  // Deployed routes are rate-limited per client IP (Silver OpenShift: 75 new TCP
  // connections / 150 HTTP requests per 3 s). A fresh context burst is ~40+
  // connections, so deployed spacing is 5.5 s per worker (connection-budget.ts):
  // 2 workers then draw ~40/5.5 ≈ 22 conns/3 s each (~44 combined), leaving
  // headroom for route.fetch direct connections and retry bursts. The former
  // 1-worker × 3.5 s layout already drew ~34 conns/3 s; doubling workers on that
  // gap (~69 conns/3 s) left no headroom and produced ECONNREFUSED bursts in CI.
  fullyParallel: isLocalBaseUrl,
  workers: isLocalBaseUrl ? undefined : 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ["html", { open: "never" }],
    ["github"],
    ["junit", { outputFile: "reports/playwright/junit.xml" }],
    ["playwright-timeline-reporter", { outputFile: "reports/playwright/timeline.html" }],
    ["./playwright/reporters/quality/reporter.ts"],
    ...(process.env.CI ? [["blob"] as ["blob"]] : []),
  ],
  use: {
    baseURL,
    // Hard cap on any single action's actionability wait. Without it a covered
    // or perpetually-re-rendering Carbon element silently consumes the whole
    // test timeout (traced live: an opener.click() held 350 s of a 360 s run).
    actionTimeout: 20_000,
    // Public repo: CI artifacts are downloadable by any GitHub user. Traces record
    // request headers/tokens and videos capture typed MFA codes, so keep both off in
    // CI; they stay available for local debugging.
    trace: process.env.CI ? "off" : "on-first-retry",
    // Public repo: CI artifacts are downloadable by any GitHub user. A failure
    // screenshot taken mid-IdP-credential-entry can expose a live TOTP code
    // (30 s replay window), so screenshots join trace/video in being CI-off.
    // Local runs keep them; the SSO-deployed lane will get a project-scoped
    // policy when the lane split (EGM B5/F-16) lands.
    screenshot: process.env.CI ? "off" : "only-on-failure",
    video: process.env.CI ? "off" : "retain-on-failure",
  },
  projects: [
    {
      name: "bdd",
      testDir: bddTestDir,
      grepInvert,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
