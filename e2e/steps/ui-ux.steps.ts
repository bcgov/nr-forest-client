import { expect } from "@playwright/test";

import {
  cssAttrValue,
  expectComputedStyle,
  fieldHost,
  SCOPE_SELECTORS,
  scopeRoot,
  type Root,
} from "../playwright/helpers/form";
import { Then } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/ui_ux_steps.ts

/**
 * Cypress walked every descendant and checked those whose own text equals `text`.
 * Playwright's :text-is() selects the elements whose text is exactly `text`.
 */
const expectTextProperty = async (
  root: Root,
  text: string,
  property: string,
  value: string,
): Promise<void> => {
  const matches = root.locator(`:text-is(${JSON.stringify(text)})`);
  const count = await matches.count();
  for (let index = 0; index < count; index += 1) {
    await expectComputedStyle(matches.nth(index), property, value);
  }
};

const resolveScope = (scope: string): string => SCOPE_SELECTORS[scope] ?? scope;

Then(
  "The {string} component is using the font {string}",
  async ({ page }, component: string, font: string) => {
    const host = fieldHost(page, component);
    await expect(host).toBeAttached();
    await expectComputedStyle(host, "font-family", font);
  },
);

Then(
  "The {string} component is using the font {string} for the {string}",
  async ({ page, ctx }, component: string, font: string, scope: string) => {
    let root: Root;
    if (scope === "Primary location" || scope === "Primary contact") {
      root = scopeRoot(page, scope);
    } else if (ctx.idir) {
      root = page
        .locator("cds-accordion cds-accordion-item")
        .locator("div", { hasText: scope })
        .first()
        .locator("xpath=../..");
    } else {
      root = page.locator(`div.frame-01[data-text="${cssAttrValue(scope)}"]`);
    }
    await expectComputedStyle(fieldHost(root, component), "font-family", font);
  },
);

Then("The {string} has weight {string}", async ({ page }, text: string, weight: string) => {
  await expectTextProperty(page.locator("body"), text, "font-weight", weight);
});

Then(
  "The {string} has weight {string} inside the {string}",
  async ({ page }, text: string, weight: string, scope: string) => {
    await expectTextProperty(page.locator(resolveScope(scope)), text, "font-weight", weight);
  },
);

Then("The {string} size is {string}", async ({ page }, text: string, size: string) => {
  await expectTextProperty(page.locator("body"), text, "font-size", size);
});

Then(
  "The {string} size is {string} inside the {string}",
  async ({ page }, text: string, size: string, scope: string) => {
    await expectTextProperty(page.locator(resolveScope(scope)), text, "font-size", size);
  },
);
