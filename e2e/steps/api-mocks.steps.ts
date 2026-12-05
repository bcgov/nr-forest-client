import { installApiMocks, installCatchAll, waitForAlias } from "../playwright/helpers/api-mocks";
import { Given, When } from "./fixtures";

// Mock API harness for the form and unauthorized-access features. Presets live in
// playwright/helpers/api-mocks.ts; they are ports of the Cypress cy.intercept lists.

Given("API mocks for {string} are configured", async ({ page }, preset: string) => {
  await installApiMocks(page, preset);
});

Given("API mocks are configured", async ({ page }) => {
  await installCatchAll(page);
});

When("I wait for {string}", async ({ page }, alias: string) => {
  await waitForAlias(page, alias);
});
