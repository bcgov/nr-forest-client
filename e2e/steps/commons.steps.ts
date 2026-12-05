import { expect } from "@playwright/test";

import { clickButton, cssAttrValue, fieldHost, notificationLocator, scopeRoot, typeInto } from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/commons.ts

Then("I add a new location called {string}", async ({ page }, location: string) => {
  await clickButton(page, "Add another location");
  await expect(page.locator('[data-text="Additional location"]')).toBeVisible();
  await typeInto(scopeRoot(page, "Additional location"), "Location name", location);
  await expect(page.locator(`[data-text="${cssAttrValue(location)}"]`)).toBeVisible();
});

Then("I add a new contact called {string}", async ({ page }, contactName: string) => {
  await clickButton(page, "Add another contact");
  await expect(page.locator('[data-text="Additional contact"]')).toBeVisible();

  const [firstName, ...lastName] = contactName.split(" ");
  await typeInto(scopeRoot(page, "Additional contact"), "First name", firstName);
  // The section title becomes "<first name> " (with trailing space) once typed.
  await expect(page.locator(`[data-text="${cssAttrValue(`${firstName} `)}"]`)).toBeVisible();
  await typeInto(scopeRoot(page, `${firstName} `), "Last name", lastName.join(" "));
});

/* Error messages */

Then(
  "I should see the {string} message {string} on the {string}",
  async ({ page, ctx }, kind: string, message: string, location: string) => {
    const notification = notificationLocator(page, ctx.idir, location, kind);
    await expect(notification.first()).toBeAttached();
    await expect(notification.first()).toContainText(message);
  },
);

Then(
  "The field {string} should have the {string} message {string}",
  async ({ page }, field: string, kind: string, message: string) => {
    const host = fieldHost(page, field);
    const target = kind === "error" ? host.locator("#invalid-text") : host.locator(".cds--form-requirement");
    await expect(target.first()).toContainText(message);
  },
);
