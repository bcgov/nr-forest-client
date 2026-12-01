import { expect, test } from "@playwright/test";

test.describe("Login screen", () => {
  test("shows landing page with login options", async ({ page }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Forests Client Management System" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Create and manage client accounts",
      }),
    ).toBeVisible();

    await expect(
      page.getByRole("button", { name: "Log in with IDIR" }),
    ).toBeVisible();
  });
});
