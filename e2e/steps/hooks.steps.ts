import { loginBcsc, loginBceid, loginIdir, type LoginCredentials } from "../playwright/auth/login";
import { credentials } from "../playwright/env";
import { expect } from "@playwright/test";
import { Before } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/loginsHooks.ts.
// Real SSO logins (D-006): credentials come from env, never from feature files.

const requireCredentials = (
  kind: "editor" | "admin" | "viewer" | "bceid" | "bcsc",
): LoginCredentials => {
  const { username, password, ...rest } = credentials()[kind] as LoginCredentials;
  if (!username || !password) {
    throw new Error(`Username or password for ${kind} not found.`);
  }
  return { username, password, ...rest };
};

const waitForHeader = async (page: import("@playwright/test").Page) => {
  await expect(page.locator("cds-header").first()).toBeVisible();
};

Before({ tags: "@loginAsEditor" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(240_000);
  await loginIdir(page, requireCredentials("editor"));
  await waitForHeader(page);
});

Before({ tags: "@loginAsAdmin" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(240_000);
  await loginIdir(page, requireCredentials("admin"));
  await waitForHeader(page);
});

Before({ tags: "@loginAsViewer" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(240_000);
  await loginIdir(page, requireCredentials("viewer"));
  await waitForHeader(page);
});

Before({ tags: "@loginAsBCeID" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(180_000);
  await loginBceid(page, requireCredentials("bceid"));
  await waitForHeader(page);
});

Before({ tags: "@loginAsBCSC" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(180_000);
  await loginBcsc(page, requireCredentials("bcsc"));
  await waitForHeader(page);
});
