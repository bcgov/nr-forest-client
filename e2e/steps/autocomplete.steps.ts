import { autocompleteSelect, autocompleteSelectByKeyboard, scopeRoot } from "../playwright/helpers/form";
import { Then, When } from "./fixtures";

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
    await autocompleteSelect(page, await scopeRoot(page, sectionTitle), fieldLabel, search, value);
  },
);

// Keyboard-only autocomplete path; isolated for future BDD coverage (not wired into existing features).
When(
  "I select {string} from the {string} form autocomplete using the keyboard",
  async ({ page }, value: string, input: string) => {
    await autocompleteSelectByKeyboard(page, page, input, value, value);
  },
);
