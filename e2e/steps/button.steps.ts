import { expect } from "@playwright/test";

import { clickButton } from "../playwright/helpers/form";
import { When } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/button_steps.ts

When("I click on the {string} button", async ({ page }, name: string) => {
  await clickButton(page, name);
});

When("I click on next", async ({ page, ctx }) => {
  // cds-button can re-render between wizard steps; re-resolve per click and
  // scroll into view to avoid below-viewport hit-testing stalls (trap 3).
  const nextButton = () => page.locator('cds-button[data-text="Next"]').first();
  const target = nextButton();
  await target.scrollIntoViewIfNeeded();
  // Shadow-DOM trap: the cds-button HOST never reports "disabled" to Playwright,
  // so a click can land while the inner <button> is still disabled (async
  // validation) and silently do nothing. Like the Cypress step
  // (`.shadow().find("button").should("be.enabled")`) and like a real user,
  // wait until the real button is enabled before clicking.
  await expect(target.locator("button")).toBeEnabled({ timeout: 30_000 });
  if (!ctx.idir) {
    await target.click();
    return;
  }
  const matches = page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/api\/clients\/matches/.test(r.url()),
    { timeout: 90_000 },
  );
  await nextButton().click();
  await matches;
});

When("I submit", async ({ page, ctx }) => {
  const url = ctx.idir ? /\/api\/clients\/submissions\/staff/ : /\/api\/clients\/submissions$/;
  const submit = page.waitForResponse(
    (r) => r.request().method() === "POST" && url.test(r.url()),
    { timeout: 90_000 },
  );
  // Re-resolve per click: cds-button may re-render; scroll to avoid viewport stalls.
  const button = page.locator('cds-button[data-text="Submit"]').first();
  await button.scrollIntoViewIfNeeded();
  // Same shadow-DOM trap as Next: wait for the inner <button> to be enabled.
  await expect(button.locator("button")).toBeEnabled({ timeout: 30_000 });
  await button.click();
  await submit;
});
