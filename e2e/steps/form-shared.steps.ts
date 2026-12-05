import { expect } from "@playwright/test";

import { cssAttrValue, fillById } from "../playwright/helpers/form";
import { Then, When } from "./fixtures";

// Steps shared by the BCeID, BCSC and staff form features.

When("I select district {string}", async ({ page }, text: string) => {
  const host = page.locator("#district").first();
  await expect(host).toBeVisible();
  await host.locator("[part='trigger-button']").first().click();
  // District items are keyed by code: "DCC - Cariboo-Chilcotin ..." -> "DCC".
  // Cypress asserted the value on the clicked item (the host reports the bare name).
  const item = host.locator(`cds-combo-box-item[data-id="${cssAttrValue(text.split(" - ")[0])}"]`).first();
  await item.click();
  await expect
    .poll(() => item.evaluate((el) => (el as unknown as { value?: string }).value))
    .toBe(text);
});

When("I fill {string} with {string}", async ({ page }, selector: string, value: string) => {
  await fillById(page, selector, value);
});

When("I click the wizard submit button", async ({ page }) => {
  await page.locator("[data-test='wizard-submit-button']").click();
});

Then("the wizard submit button should be disabled", async ({ page }) => {
  await expect(page.locator("[data-test='wizard-submit-button']").locator("button")).toBeDisabled();
});

Then("the wizard submit button should be enabled", async ({ page }) => {
  await expect(page.locator("[data-test='wizard-submit-button']").locator("button")).toBeEnabled();
});
