import { expect, type Locator, type Page } from "@playwright/test";

import { connectionBudget } from "./connection-budget.ts";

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
    // route.fetch() opens its own TCP connection outside the browser pool;
    // pace it through the shared connection budget so the flag rewrite does
    // not stack on the fresh-context burst (CI ECONNREFUSED on this fetch).
    await connectionBudget.beforeDirectFetch();
    const response = await route.fetch();
    const body = await response.text();
    const rewrite = /window\.localStorage\.setItem\((["'`])VITE_FEATURE_FLAGS\1,\s*(['"`])[\s\S]*?\2\);?/;
    // Test MATCHING explicitly: when the deployed flags are already exactly the
    // requested value (e.g. '{}' == '{}'), the rewrite is a legitimate no-op and
    // body-equality would misdiagnose it as format drift. (Seen live: the CI
    // fail-loud fired on every flags-pinned scenario for precisely that reason.)
    if (!rewrite.test(body)) {
      if (body.includes("VITE_FEATURE_FLAGS")) {
        throw new Error(
          "setFeatureFlags: params.js VITE_FEATURE_FLAGS line does not match the rewrite regex — update cypress-compat.ts before trusting flag-scoped scenarios.",
        );
      }
    }
    const rewritten = body.replace(
      rewrite,
      `window.localStorage.setItem("VITE_FEATURE_FLAGS",'${serialized}');`,
    );
    await route.fulfill({
      response,
      body: rewritten,
      contentType: response.headers()["content-type"] ?? "application/javascript",
    });
  });
};
