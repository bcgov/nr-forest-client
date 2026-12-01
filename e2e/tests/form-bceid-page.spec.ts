import { expect, test } from "@playwright/test";

import { seedMockSession } from "../playwright/auth/mock-session";
import { fillFormEntry } from "../playwright/helpers/cypress-compat";

// Ported from frontend/cypress/e2e/pages/FormBCeIDPage.cy.ts
// TODO(S5-mock-harness): wire mock auth + API stubs/fixtures for full runnability.
test.describe.skip("BCeID Form", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/codes/districts?page=0&size=250", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/districts.json" }),
    );
    await page.route("**/api/clients/name/*", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/business.json" }),
    );
    await page.route("**/api/clients/XX9016140", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/example.json" }),
    );
    await page.route("**/api/clients/individual/*", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
    );
    await page.route("**/api/codes/countries/CA/provinces?page=0&size=250", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/provinces.json" }),
    );
    await page.route("**/api/codes/countries?page=0&size=250", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/countries.json" }),
    );
    await page.route("**/api/clients/submissions/duplicate-check/R/XX9016140", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/submissionDuplicationCheckRegisteredValid.json" }),
    );
    await page.route("**/api/clients/submissions/duplicate-check/U/NaN", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/submissionDuplicationCheckUnregisteredValid.json" }),
    );
    await page.route("**/api/submission-limit", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", path: "../frontend/cypress/fixtures/submissionLimitValid.json" }),
    );
  });

  test("should render the component", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#landing-title")).toContainText("Forests Client Management System");
    await expect(page.locator("#landing-subtitle")).toContainText("Create and manage client accounts");
  });

  test("should render the form", async ({ page }) => {
    await page.goto("/");
    await seedMockSession(page, { email: "uattest@forest.client", name: "Uat Test", provider: "bceidbusiness" });
    await page.goto("/");

    await page.locator("#district").click();
    await page.locator('#district cds-combo-box-item[data-id="DCC"]').click();

    await expect(page.locator("cds-inline-notification")).toBeVisible();

    await page.locator("#business").locator("input").fill("Valid Company");
    await page.locator('cds-combo-box-item[data-id="XX9016140"]').click();

    await expect(page.locator("#birthdate")).toBeVisible();

    await fillFormEntry(page, "#birthdateYear", "2001");
    await fillFormEntry(page, "#birthdateMonth", "05");
    await fillFormEntry(page, "#birthdateDay", "30");

    await page.locator('[data-test="wizard-next-button"]').click();
    // TODO: assert next step / logout parity
  });

  test.describe("Progress Indicator", () => {
    for (const { viewportWidth, orientation } of [
      { viewportWidth: 400, orientation: "vertical" },
      { viewportWidth: 671, orientation: "vertical" },
      { viewportWidth: 672, orientation: "horizontal" },
      { viewportWidth: 1200, orientation: "horizontal" },
    ] as const) {
      test(`when viewport width is ${viewportWidth} should display steps ${orientation}ly`, async ({ page }) => {
        await page.setViewportSize({ width: viewportWidth, height: 600 });
        await page.goto("/");
        await seedMockSession(page, { email: "uattest@forest.client", name: "Uat Test", provider: "bceidbusiness" });
        await page.goto("/");

        const rects = await page.evaluate(() => {
          return ["Step 1", "Step 2", "Step 3", "Step 4"].map((text) => {
            const el = Array.from(document.querySelectorAll("*")).find((n) => n.textContent?.trim() === text);
            const r = el?.getBoundingClientRect();
            return r ? { top: r.top, left: r.left } : null;
          });
        });

        const [r1, r2, r3, r4] = rects.filter(Boolean) as Array<{ top: number; left: number }>;
        if (orientation === "horizontal") {
          expect(r1.top).toEqual(r2.top);
          expect(r2.top).toEqual(r3.top);
          expect(r3.top).toEqual(r4.top);
          expect(r1.left).toBeLessThan(r2.left);
          expect(r2.left).toBeLessThan(r3.left);
          expect(r3.left).toBeLessThan(r4.left);
        } else {
          expect(r1.left).toEqual(r2.left);
          expect(r2.left).toEqual(r3.left);
          expect(r3.left).toEqual(r4.left);
          expect(r1.top).toBeLessThan(r2.top);
          expect(r2.top).toBeLessThan(r3.top);
          expect(r3.top).toBeLessThan(r4.top);
        }
      });
    }
  });
});
