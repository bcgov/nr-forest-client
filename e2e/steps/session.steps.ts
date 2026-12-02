import { expect } from "@playwright/test";

import { isLoggedIn, logOut } from "../playwright/auth/login";
import { Then, When } from "./fixtures";

// Session assertions/actions shared by the @loginAs* scenarios.

Then("I should be logged in", async ({ page }) => {
  await expect(page.locator("[data-id='logout-btn']").first()).toBeVisible({ timeout: 30_000 });
});

When("I log out", async ({ page }) => {
  await logOut(page);
});

Then("I should be logged out", async ({ page }) => {
  expect(await isLoggedIn(page)).toBe(false);
});
