import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Compatibility helpers for Cypress->Playwright e2e conversions.
 * These are best-effort ports of frontend/cypress/support/commands.ts helpers.
 * TODO(S5): harden selectors for Carbon Web Components shadow DOM and replace
 * ad-hoc waits with deterministic UI assertions.
 */

export const addToLocalStorage = async (page: Page, key: string, value: unknown) => {
  await page.addInitScript(
    ({ k, v }) => window.localStorage.setItem(k, JSON.stringify(v)),
    { k: key, v: value },
  );
};

/**
 * Feature flags are read from localStorage (VITE_FEATURE_FLAGS) before the build
 * env (src/CoreConstants.ts).
 *
 * On the deployed Caddy app, /data/params.js overwrites VITE_FEATURE_FLAGS on
 * load, so we intercept and rewrite that line (the original route-based approach,
 * which provably works against the deployed app). On the dev server params.js is
 * served empty, so the localStorage init script is kept as belt-and-braces.
 */
export const setFeatureFlags = async (page: Page, flags: Record<string, boolean>) => {
  const serialized = JSON.stringify(flags);
  await addToLocalStorage(page, "VITE_FEATURE_FLAGS", flags);
  await page.route("**/data/params.js", async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    const rewritten = body.replace(
      /window\.localStorage\.setItem\((["'])VITE_FEATURE_FLAGS\1,\s*(['"])[^'"]*\2\);?/,
      `window.localStorage.setItem("VITE_FEATURE_FLAGS",'${serialized}');`,
    );
    await route.fulfill({
      response,
      body: rewritten,
      contentType: response.headers()["content-type"] ?? "application/javascript",
    });
  });
};

/** Port of cy.fillFormEntry (Carbon cds-text-input/textarea inside shadow DOM). */
export const fillFormEntry = async (
  page: Page,
  field: string,
  value: string,
  options: { delayMS?: number; area?: boolean; skipBlur?: boolean } | number = 0,
) => {
  const opts = typeof options === "number" ? { delayMS: options } : options;
  const locator = page.locator(field);
  await expect(locator).toBeVisible();
  // Carbon web components render input inside shadow DOM; Playwright pierces open shadow.
  const input = locator.locator(opts.area ? "textarea" : "input").first();
  await input.fill(value);
  if (!opts.skipBlur) {
    await input.blur();
  }
};

/** Port of cy.selectFormEntry (cds-dropdown/cds-combo-box style). */
export const selectFormEntry = async (
  page: Page,
  field: string,
  value: string,
  _box = false,
) => {
  const locator = page.locator(field);
  await expect(locator).toBeVisible();
  await locator.click();
  // Try selecting by visible item text; adjust selector as needed per component.
  const item = page.locator(`cds-combo-box-item, cds-dropdown-item`).filter({ hasText: value }).first();
  if (await item.isVisible().catch(() => false)) {
    await item.click();
  } else {
    // fallback: type into the field
    await locator.locator("input").first().fill(value);
    await page.keyboard.press("Enter");
  }
};

/** Port of cy.selectAutocompleteEntry. */
export const selectAutocompleteEntry = async (
  page: Page,
  field: string,
  value: string,
  dataId?: string,
) => {
  const locator = page.locator(field);
  await expect(locator).toBeVisible();
  await locator.locator("input").first().fill(value);
  if (dataId) {
    const item = page.locator(`[data-id="${dataId}"]`).first();
    await item.click();
  } else {
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
  }
};
