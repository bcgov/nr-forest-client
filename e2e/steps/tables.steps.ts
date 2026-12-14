import type { DataTable } from "playwright-bdd";

import { fillRow } from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/tables_steps.ts

Then("I fill the form as follows", async ({ page }, table: DataTable) => {
  for (const row of table.rows()) {
    await fillRow(page, row);
  }
});

Then("I fill the {string} address with the following", async ({ page }, location: string, table: DataTable) => {
  for (const row of table.rows()) {
    await fillRow(page, row, location, false);
  }
});

Then(
  "I fill the {string} information with the following",
  async ({ page }, contactName: string, table: DataTable) => {
    for (const row of table.rows()) {
      await fillRow(page, row, contactName.trim());
    }
  },
);
