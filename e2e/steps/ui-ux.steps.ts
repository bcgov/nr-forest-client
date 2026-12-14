import { expect } from "@playwright/test";

import {
  cssAttrValue,
  expectComputedStyle,
  fieldHost,
  SCOPE_SELECTORS,
  scopeRoot,
  sectionKeyTarget,
  type FieldTarget,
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
  // count() resolves against the DOM as it is right now: it never waits. Without a
  // wait first, a target that has not rendered yet yields 0 matches, the loop below
  // runs zero times, and the step passes without asserting anything. Require one
  // match so a missing label fails the scenario instead of silently succeeding.
  await expect(
    matches.first(),
    `no element with the exact text "${text}" found for ${property}`,
  ).toBeAttached();
  const count = await matches.count();
  for (let index = 0; index < count; index += 1) {
    await expectComputedStyle(matches.nth(index), property, value);
  }
};

const resolveScope = (scope: string): string => SCOPE_SELECTORS[scope] ?? scope;

Then(
  "The {string} component is using the font {string}",
  async ({ page }, component: string, font: string) => {
    const host = await fieldHost(page, component);
    await expect(host).toBeAttached();
    await expectComputedStyle(host, "font-family", font);
  },
);

Then(
  "The {string} component is using the font {string} for the {string}",
  async ({ page }, component: string, font: string, scope: string) => {
    let root: FieldTarget;
    if (scope === "Primary location" || scope === "Primary contact") {
      root = await scopeRoot(page, scope);
    } else {
      // Arm 0 - the section's own `data-test` key, when the frontend emits one for this
      // title. Prepended, not substituted, so the resolution does not depend on which
      // build is deployed: from `adc9fc51d` on the key exists and wins; on an older
      // bundle it matches nothing and the two arms below run instead, unchanged from the
      // version measured to work.
      const keyed = await sectionKeyTarget(page, scope);
      if (keyed) {
        root = keyed;
      } else {
        // Audience no longer forks the scope (EGM F-13): try the explicit
        // data-text contract first, then the staff accordion - located by its
        // header button instead of xpath parent hops (V-19).
        const byDataText = page.locator(`div.frame-01[data-text="${cssAttrValue(scope)}"]`);
        root =
          (await byDataText.count()) > 0
            ? byDataText.first()
            : page
                .locator("cds-accordion-item")
                .filter({ has: page.locator("button", { hasText: scope }) })
                .first();
      }
    }
    await expectComputedStyle(await fieldHost(root, component), "font-family", font);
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
