import { clearInput, replaceInput, scopeRoot, typeInto } from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/text_input_steps.ts

Then("I type {string} into the {string} form input", async ({ page }, text: string, input: string) => {
  await typeInto(page, input, text);
});

Then("I clear the {string} form input", async ({ page }, input: string) => {
  await clearInput(page, input);
});

Then(
  "I type {string} into the {string} form input for the {string}",
  async ({ page }, value: string, fieldLabel: string, sectionTitle: string) => {
    await typeInto(await scopeRoot(page, sectionTitle), fieldLabel, value);
  },
);

Then("I replace the {string} with {string} form input", async ({ page }, input: string, text: string) => {
  await replaceInput(page, input, text);
});

Then(
  "I replace the {string} with {string} form input for the {string}",
  async ({ page }, fieldLabel: string, value: string, sectionTitle: string) => {
    await replaceInput(await scopeRoot(page, sectionTitle), fieldLabel, value);
  },
);
