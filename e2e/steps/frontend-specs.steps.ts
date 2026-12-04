import { expect, test } from "@playwright/test";

import { seedMockSession } from "../playwright/auth/mock-session";
import { connectionBudget, shouldBudgetPageLoad } from "../playwright/helpers/connection-budget.ts";
import { setFeatureFlags } from "../playwright/helpers/cypress-compat";
import { Given, When, Then } from "./fixtures";

// ---------------------------------------------------------------------------
// Auth / session
// ---------------------------------------------------------------------------

Given(
  "I am logged in as {string} user {string} with roles {string}",
  async ({ page, ctx }, providerLabel: string, email: string, rolesCsv: string) => {
    ctx.idir = providerLabel === "IDIR";
    const providerMap: Record<string, string> = {
      IDIR: "idir",
      "BCeID Business": "bceidbusiness",
      BCSC: "bcsc",
    };
    const provider = providerMap[providerLabel] ?? providerLabel.toLowerCase();
    const roles = rolesCsv
      ? rolesCsv.split(",").map((r) => r.trim()).filter(Boolean)
      : [];
    await seedMockSession(page, {
      email,
      name: "Uat Test",
      provider,
      given_name: "James",
      family_name: "Baxter",
      "cognito:groups": roles,
    } as any);
  },
);

Given(
  "I am logged in as {string} user {string}",
  async ({ page, ctx }, providerLabel: string, email: string) => {
    ctx.idir = providerLabel === "IDIR";
    const providerMap: Record<string, string> = {
      IDIR: "idir",
      "BCeID Business": "bceidbusiness",
      BCSC: "bcsc",
    };
    const provider = providerMap[providerLabel] ?? providerLabel.toLowerCase();
    await seedMockSession(page, { email, name: "Uat Test", provider } as any);
  },
);

// ---------------------------------------------------------------------------
// Navigation / viewport
// ---------------------------------------------------------------------------

const base = process.env.BASE_URL ?? process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isLocalEnv = /localhost|127\.0\.0\.1/.test(base);

When("I navigate to {string}", async ({ page }, path: string) => {
  if (shouldBudgetPageLoad()) await connectionBudget.beforePageLoad();
  await page.goto(
    path,
    isLocalEnv ? undefined : { waitUntil: "domcontentloaded", timeout: 60_000 },
  );
});

Given("the viewport is {int} x {int}", async ({ page }, width: number, height: number) => {
  await page.setViewportSize({ width, height });
});

// ---------------------------------------------------------------------------
// Generic assertions
// ---------------------------------------------------------------------------

Then("I should see text {string}", async ({ page }, text: string) => {
  // Cypress cy.contains() resolves the first match; mirror that.
  await expect(page.getByText(text).first()).toBeVisible();
});

Then("I should not see text {string}", async ({ page }, text: string) => {
  await expect(page.getByText(text)).toHaveCount(0);
});

Then("the current path should be {string}", async ({ page }, path: string) => {
  await expect(page).toHaveURL(new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
});

Then("I should see {int} {string} element(s)", async ({ page }, count: number, selector: string) => {
  await expect(page.locator(selector)).toHaveCount(count);
});

Then("I should see button {string}", async ({ page }, name: string) => {
  await expect(page.getByRole("button", { name })).toBeVisible();
});

Then(
  "I should see an actionable notification {string}",
  async ({ page }, text: string) => {
    await expect(page.locator("cds-actionable-notification").first()).toContainText(text);
  },
);

Then(
  "the screen element {string} should have class {string}",
  async ({ page }, selector: string, className: string) => {
    await expect(page.locator(selector)).toHaveAttribute("class", className);
  },
);

// ---------------------------------------------------------------------------
// Feature flags
// ---------------------------------------------------------------------------

Given("feature flags are set to:", async ({ page }, dataTable: any) => {
  const rows = dataTable.hashes();
  const flags: Record<string, boolean> = {};
  for (const row of rows) {
    if (row.flag) flags[row.flag] = row.value === "true";
  }
  await setFeatureFlags(page, flags);
});

// ---------------------------------------------------------------------------
// Scaffold placeholder
// ---------------------------------------------------------------------------

Given("the test is pending implementation", async () => {
  test.skip(true, "Scenario scaffolded from Cypress - step definitions pending.");
});
