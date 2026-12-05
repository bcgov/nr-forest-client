import { Then } from "./fixtures";

import { cssAttrValue } from "../playwright/helpers/form";

// Ported from cypress/cypress/support/step_definitions/radio_check_steps.ts

Then(
  "I mark {string} on the {string} {string} input",
  async ({ page }, value: string, input: string, _kind: string) => {
    await page
      .locator(`cds-radio-button-group[legend-text="${cssAttrValue(input)}"]`)
      .locator(`cds-radio-button[label-text="${cssAttrValue(value)}"]`)
      .click();
  },
);
