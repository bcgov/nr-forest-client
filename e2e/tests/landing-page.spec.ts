import { expect, test } from "@playwright/test";

const setFeatureFlags = async (
  page: import("@playwright/test").Page,
  flags: Record<string, boolean>,
) => {
  await page.route("**/data/params.js", async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace(
      /window\.localStorage\.setItem\("VITE_FEATURE_FLAGS",\s*'[^']*'\);?/,
      `window.localStorage.setItem("VITE_FEATURE_FLAGS",'${JSON.stringify(flags)}');`,
    );
    await route.fulfill({ response, body, contentType: "application/javascript" });
  });
};

test.describe("Landing page", () => {
  test("hides dev buttons if their feature flags are disabled", async ({ page }) => {
    await setFeatureFlags(page, {});
    await page.goto("/");

    await expect(page.locator("cds-button")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Log in with IDIR" })).toBeVisible();
  });

  test("displays the dev buttons if their feature flags are enabled", async ({ page }) => {
    await setFeatureFlags(page, {
      BCEID_LOGIN: true,
      BCSC_LOGIN: true,
      ROLE_LOGIN: true,
    });
    await page.goto("/");

    await expect(page.locator("cds-button")).toHaveCount(4);
  });
});
