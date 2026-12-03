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
  await button.click();
  await submit;
});
