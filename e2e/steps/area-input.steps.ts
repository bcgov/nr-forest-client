import { clearArea, scopeRoot, typeIntoArea } from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/area_input_steps.ts

Then("I type {string} into the {string} form input area", async ({ page }, text: string, input: string) => {
  await typeIntoArea(page, input, text);
});

Then("I clear the {string} form input area", async ({ page }, input: string) => {
  await clearArea(page, input);
});

Then(
  "I type {string} into the {string} form input area for the {string}",
  async ({ page }, value: string, fieldLabel: string, sectionTitle: string) => {
    await typeIntoArea(await scopeRoot(page, sectionTitle), fieldLabel, value);
  },
);
