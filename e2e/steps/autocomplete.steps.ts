import { autocompleteSelect, scopeRoot } from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/autocomplete_steps.ts

Then(
  "I type {string} and select {string} from the {string} form autocomplete",
  async ({ page }, search: string, value: string, input: string) => {
    await autocompleteSelect(page, page, input, search, value);
  },
);

Then(
  "I type {string} and select {string} from the {string} form autocomplete for the {string}",
  async ({ page }, search: string, value: string, fieldLabel: string, sectionTitle: string) => {
    await autocompleteSelect(page, scopeRoot(page, sectionTitle), fieldLabel, search, value);
  },
);
