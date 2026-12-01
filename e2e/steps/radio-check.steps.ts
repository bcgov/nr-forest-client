import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/radio_check_steps.ts

Then(
  "I mark {string} on the {string} {string} input",
  async ({ page }, value: string, input: string, _kind: string) => {
    await page
      .locator(`cds-radio-button-group[legend-text="${input}"]`)
      .locator(`cds-radio-button[label-text="${value}"]`)
      .click();
  },
);
