import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Deployed-lane feature-flag injection via the params.js route rewrite.
 * The former Cypress-command ports (fillFormEntry/selectFormEntry/
 * selectAutocompleteEntry) are deleted: playwright/helpers/form.ts holds the
 * supported, shadow-DOM-correct equivalents, and the weaker ports invited
 * bad conversions (e.g. typing into dropdowns that have no input).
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
      /window\.localStorage\.setItem\((["'`])VITE_FEATURE_FLAGS\1,\s*(['"`])[\s\S]*?\2\);?/,
      `window.localStorage.setItem("VITE_FEATURE_FLAGS",'${serialized}');`,
    );
    // Fail loudly instead of silently keeping production flags: a format drift
    // here would flip "I cannot see …" scenarios with no explanatory failure.
    if (rewritten === body && body.includes("VITE_FEATURE_FLAGS")) {
      throw new Error(
        "setFeatureFlags: params.js VITE_FEATURE_FLAGS line no longer matches the rewrite regex — update cypress-compat.ts before trusting flag-scoped scenarios.",
      );
    }
    await route.fulfill({
      response,
      body: rewritten,
      contentType: response.headers()["content-type"] ?? "application/javascript",
    });
  });
};
