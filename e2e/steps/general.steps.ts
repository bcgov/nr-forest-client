import { expect } from "@playwright/test";

import { budgetedPageGoto } from "../playwright/helpers/connection-budget.ts";
import { textMatcher } from "../playwright/helpers/form";
import { Given, Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/general_steps.ts

const base = process.env.BASE_URL ?? process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isLocalEnv = /localhost|127\.0\.0\.1/.test(base);

Given("I visit {string}", async ({ page }, url: string) => {
  await budgetedPageGoto(
    page,
    url,
    isLocalEnv ? { waitUntil: "load" } : { waitUntil: "domcontentloaded", timeout: 60_000 },
  );
});

Then("I can read {string}", async ({ page }, title: string) => {
  await expect(page.getByText(textMatcher(title)).first()).toBeVisible();
});

Then("I cannot see {string}", async ({ page }, text: string) => {
  await expect(page.getByText(textMatcher(text))).toHaveCount(0);
});

Then("I wait for the text {string} to appear", async ({ page }, text: string) => {
  // The BC Registries success text and its degraded state are mutually
  // exclusive (BcRegisteredClientInformationWizardStep.vue:416-427 vs :465-475).
  // Fail on the explicit degraded signal rather than waiting for text the app
  // has already reported it cannot render.
  await expect(page.locator("#bcRegistryDownNotification")).toHaveCount(0);
  await expect(page.getByText(textMatcher(text)).first()).toBeVisible({ timeout: 30_000 });
});

/**
 * Cypress waited on a named `cy.intercept` alias here. Playwright has no alias
 * registry, so this waits for the text with the same 10 s budget.
 */
Then(
  "I wait for the text {string} to appear after {string}",
  async ({ page }, text: string, _waitFor: string) => {
    await expect(page.getByText(textMatcher(text)).first()).toBeVisible({ timeout: 10_000 });
  },
);

Then("I am a {string} user", async ({}, _userType: string) => {
  // Descriptive only (as in the Cypress step); the login comes from the @loginAs* tag.
});

// Selector-based assertions (Cypress `cy.get(selector).should(...)` parity).

Then("I should see {string} contain {string}", async ({ page }, selector: string, text: string) => {
  await expect(page.locator(selector).first()).toContainText(text, { timeout: 30_000 });
});

Then("I should see {string} visible", async ({ page }, selector: string) => {
  await expect(page.locator(selector).first()).toBeVisible({ timeout: 30_000 });
});

Then("element {string} should exist", async ({ page }, selector: string) => {
  await expect(page.locator(selector).first()).toBeAttached();
});

Then("element {string} should not exist", async ({ page }, selector: string) => {
  await expect(page.locator(selector)).toHaveCount(0);
});
