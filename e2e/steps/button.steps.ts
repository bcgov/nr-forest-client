import { clickButton } from "../playwright/helpers/form";
import { When } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/button_steps.ts

When("I click on the {string} button", async ({ page }, name: string) => {
  await clickButton(page, name);
});

When("I click on next", async ({ page, ctx }) => {
  const next = page.locator('cds-button[data-text="Next"]');
  if (!ctx.idir) {
    await next.click();
    return;
  }
  const matches = page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/api\/clients\/matches/.test(r.url()),
    { timeout: 30_000 },
  );
  await next.click();
  await matches;
});

When("I submit", async ({ page, ctx }) => {
  const url = ctx.idir ? /\/api\/clients\/submissions\/staff/ : /\/api\/clients\/submissions$/;
  const submit = page.waitForResponse(
    (r) => r.request().method() === "POST" && url.test(r.url()),
    { timeout: 60_000 },
  );
  const button = page.locator('cds-button[data-text="Submit"]');
  await button.scrollIntoViewIfNeeded();
  await button.click();
  await submit;
});
