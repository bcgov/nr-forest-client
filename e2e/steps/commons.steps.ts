import { expect } from "@playwright/test";

import {
  clickButton,
  cssAttrValue,
  fieldHost,
  notificationLocator,
  scopeRoot,
  typeInto,
} from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/commons.ts

Then("I add a new location called {string}", async ({ page }, location: string) => {
  await clickButton(page, "Add another location");
  await expect(page.locator('[data-text="Additional location"]')).toBeVisible();
  // scopeRoot, not the raw [data-text] anchor: the accordion's data-text IS the
  // location name (`address.locationName || 'Additional location'`,
  // LocationsWizardStep.vue:319), so typing into the field it scopes renames the node
  // the chain hangs off - measured live, 1 match before typing and 0 after. scopeRoot
  // prefers `section-location-<id>`, which is built from the record id and cannot
  // rename itself; on a build without the hooks it falls back to the anchor's
  // `data-focus` (LocationsWizardStep.vue:322), which the same probe measured stable
  // and unique across the rename. The record index also lets "Location name" resolve as
  // `field-name_<id>` (StaffLocationGroupComponent.vue:251) instead of the label three
  // components share.
  await typeInto(await scopeRoot(page, "Additional location"), "Location name", location);
  await expect(page.locator(`[data-text="${cssAttrValue(location)}"]`)).toBeVisible();
});

Then("I add a new contact called {string}", async ({ page }, contactName: string) => {
  await clickButton(page, "Add another contact");
  await expect(page.locator('[data-text="Additional contact"]')).toBeVisible();

  const [firstName, ...lastName] = contactName.split(" ");
  // Both rows go through scopeRoot for the same reason as the location step above:
  // the accordion's data-text is `contactName(contact) || ''`
  // (ContactsWizardStep.vue:280 with :210-214), so typing either name renames the node
  // the field chain hangs off. Keyed, "First name" / "Last name" are
  // `field-firstName_<id>` / `field-lastName_<id>` (StaffContactGroupComponent.vue:190,
  // :208) - which is also why they stay out of PAGE_FIELD_ID_BY_LABEL: unscoped, the
  // client-information step declares the same labels at :289/:321.
  await typeInto(await scopeRoot(page, "Additional contact"), "First name", firstName);
  // The section title becomes "<first name> " (with trailing space) once typed.
  await expect(page.locator(`[data-text="${cssAttrValue(`${firstName} `)}"]`)).toBeVisible();
  await typeInto(await scopeRoot(page, `${firstName} `), "Last name", lastName.join(" "));
});

/* Error messages */

Then(
  "I should see the {string} message {string} on the {string}",
  async ({ page }, kind: string, message: string, location: string) => {
    const notification = notificationLocator(page, location, kind);
    await expect(notification.first()).toBeAttached();
    await expect(notification.first()).toContainText(message);
  },
);

Then(
  "The field {string} should have the {string} message {string}",
  async ({ page }, field: string, kind: string, message: string) => {
    const host = await fieldHost(page, field);
    const target = kind === "error" ? host.locator("#invalid-text") : host.locator(".cds--form-requirement");
    await expect(target.first()).toContainText(message);
  },
);
