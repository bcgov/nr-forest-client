import { expect, test } from "@playwright/test";

import { seedMockSession } from "../playwright/auth/mock-session";

test.describe.skip("unauthorized access scenarios", () => {
  // TODO(S5-mock-harness): seed mock session + stub /api/** to avoid 401 logout cascades.
  // Current mock token is not accepted by backend; guarded-redirect tests that land on
  // API-heavy pages may redirect to /logout until mock auth/API harness is wired.

  test.describe("when user role is Viewer", () => {
    test.beforeEach(async ({ page }) => {
      await seedMockSession(page, {
        email: "uattest@gov.bc.ca",
        name: "Uat Test",
        provider: "idir",
        given_name: "James",
        family_name: "Baxter",
        "cognito:groups": ["CLIENT_VIEWER"],
      });
      await page.goto("/");
    });

    test.describe("and tries to access a route that requires role Editor", () => {
      test.beforeEach(async ({ page }) => {
        await page.goto("/new-client-staff");
      });

      test("doesn't redirect but shows the unauthorized banner instead of the default content of Create client page", async ({
        page,
      }) => {
        await expect(page.locator("cds-actionable-notification")).toContainText(
          "You are not authorized to access this system or page",
        );

        // adjusts with the side-menu
        await expect(page.locator("#screen")).toHaveAttribute("class", "idir-content");

        await expect(page).toHaveURL(/\/new-client-staff$/);
        await expect(page.getByText("Create client")).toHaveCount(0);
      });
    });

    test.describe("and tries to access a route that requires a provider other than IDIR", () => {
      test.beforeEach(async ({ page }) => {
        // route for BCeID users
        await page.goto("/new-client");
      });

      test("redirects to the Search page", async ({ page }) => {
        await expect(page.getByText("Search")).toBeVisible();
        await expect(page).toHaveURL(/\/search$/);
      });
    });
  });

  const noRoleScenarios: string[][] = [[], ["unknown"]];

  for (const roles of noRoleScenarios) {
    test.describe(`when idir user has ${roles.length > 0 ? "unknown role" : "no role at all"}`, () => {
      test.beforeEach(async ({ page }) => {
        await seedMockSession(page, {
          email: "uattest@gov.bc.ca",
          name: "Uat Test",
          provider: "idir",
          given_name: "James",
          family_name: "Baxter",
          "cognito:groups": roles,
        });
        await page.goto("/");
      });

      test.describe("and tries to access any staff route", () => {
        test.beforeEach(async ({ page }) => {
          await page.goto("/search");
        });

        test("redirects to the Unauthorized page", async ({ page }) => {
          await expect(page).toHaveURL(/\/unauthorized$/);
          await expect(page.locator("cds-actionable-notification")).toContainText(
            "You are not authorized to access this system or page",
          );
          // no side-menu
          await expect(page.locator("#screen")).toHaveAttribute("class", "no-menu-content");
        });
      });

      test.describe("and tries to access a route that requires a provider other than IDIR", () => {
        test.beforeEach(async ({ page }) => {
          await page.goto("/new-client");
        });

        test("redirects to the Unauthorized page", async ({ page }) => {
          await expect(page).toHaveURL(/\/unauthorized$/);
          await expect(page.locator("cds-actionable-notification")).toContainText(
            "You are not authorized to access this system or page",
          );
          // no side-menu
          await expect(page.locator("#screen")).toHaveAttribute("class", "no-menu-content");
        });
      });
    });
  }

  test.describe("when user is BCeID", () => {
    test.beforeEach(async ({ page }) => {
      await seedMockSession(page, {
        email: "uattest@forest.client",
        name: "Uat Test",
        provider: "bceidbusiness",
      });
      await page.goto("/");
    });

    test.describe("and tries to access a route that requires the IDIR provider", () => {
      test.beforeEach(async ({ page }) => {
        // route for IDIR users
        await page.goto("/search");
      });

      test("redirects to the New client application page", async ({ page }) => {
        await expect(page.getByText("New client application")).toBeVisible();
        await expect(page).toHaveURL(/\/new-client$/);
      });
    });
  });
});
