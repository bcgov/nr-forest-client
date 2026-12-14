import { scopeRoot, selectFromInput, selectFromMultiselect } from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/select_input_steps.ts

Then("I select {string} from the {string} form input", async ({ page }, value: string, input: string) => {
  await selectFromInput(page, input, value);
});

Then(
  "I select {string} from the {string} form input for the {string}",
  async ({ page }, value: string, fieldLabel: string, sectionTitle: string) => {
    await selectFromInput(await scopeRoot(page, sectionTitle), fieldLabel, value);
  },
);

Then("I select {string} from the {string} multiselect", async ({ page }, value: string, input: string) => {
  await selectFromMultiselect(page, input, value);
});

Then(
  "I select {string} from the {string} multiselect for the {string}",
  async ({ page }, value: string, fieldLabel: string, sectionTitle: string) => {
    await selectFromMultiselect(await scopeRoot(page, sectionTitle), fieldLabel, value);
  },
);
