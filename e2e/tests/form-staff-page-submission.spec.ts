import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { seedMockSession } from "../playwright/auth/mock-session";
import { fillFormEntry, selectAutocompleteEntry, selectFormEntry } from "../playwright/helpers/cypress-compat";

// Ported from frontend/cypress/e2e/pages/FormStaffPageSubmission.cy.ts
// TODO(S5-mock-harness): wire mock auth + API/fixture harness for full runnability.
test.describe.skip("Staff Form Submission", () => {
  const fixturesDir = path.resolve(__dirname, "../../frontend/cypress/fixtures");

  const loadFixture = (name: string) =>
    JSON.parse(fs.readFileSync(path.join(fixturesDir, name), "utf-8"));

  const fillIndividual = async (page: import("@playwright/test").Page, extraData: any = {}) => {
    const data = { ...loadFixture("testdata/individualBaseData.json"), ...extraData };
    await selectFormEntry(page, "#clientType", "Individual", false);
    await fillFormEntry(page, "#firstName", data.firstName);
    await fillFormEntry(page, "#middleName", data.middleName);
    await fillFormEntry(page, "#lastName", data.lastName);
    await selectFormEntry(page, "#identificationType", data.identificationTypeValue, false);
    if (data.identificationProvinceValue) {
      await selectFormEntry(page, "#identificationProvince", data.identificationProvinceValue, false);
    }
    await fillFormEntry(page, "#clientIdentification", data.clientIdentification);
    await fillFormEntry(page, "#birthdateYear", data.birthdateYear);
    await fillFormEntry(page, "#birthdateMonth", data.birthdateMonth);
    await fillFormEntry(page, "#birthdateDay", data.birthdateDay);
  };

  const fillLocation = async (page: import("@playwright/test").Page, index: number, extraData: any = {}) => {
    const data = { ...loadFixture("testdata/locationBaseData.json"), ...extraData };
    await selectAutocompleteEntry(page, `#addr_${index}`, data.addr, data.addressId);
  };

  const fillContact = async (
    page: import("@playwright/test").Page,
    index: number,
    extraData: any = {},
    skipName = false,
  ) => {
    const data = { ...loadFixture("testdata/contactBaseData.json"), ...extraData };
    if (!skipName) {
      await fillFormEntry(page, `#firstName_${index}`, data.firstName);
      await fillFormEntry(page, `#lastName_${index}`, data.lastName);
    }
    await fillFormEntry(page, `#emailAddress_${index}`, data.emailAddress);
    await fillFormEntry(page, `#businessPhoneNumber_${index}`, data.businessPhoneNumber);
    await fillFormEntry(page, `#secondaryPhoneNumber_${index}`, data.secondaryPhoneNumber);
    await fillFormEntry(page, `#faxNumber_${index}`, data.faxNumber);
    await selectFormEntry(page, `#role_${index}`, data.role, false);
    await selectFormEntry(page, `#addressname_${index}`, data.addressname, true);
    return data;
  };

  const clickNext = async (page: import("@playwright/test").Page) => {
    await expect(page.locator("[data-test='wizard-next-button']")).toBeEnabled();
    await page.locator("[data-test='wizard-next-button']").click();
  };

  test.beforeEach(async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1920, height: 1080 });

    const apiBase = "http://localhost:8080/api";
    const fulfillJson = (file: string) => (route: any) =>
      route.fulfill({ status: 200, contentType: "application/json;charset=UTF-8", path: path.join(fixturesDir, file) });

    await page.route(`${apiBase}/codes/identification-types`, fulfillJson("identificationTypes.json"));
    await page.route(`${apiBase}/codes/countries?page=0&size=250`, fulfillJson("countries.json"));
    await page.route(`${apiBase}/codes/countries/CA/provinces?page=0&size=250`, fulfillJson("provinces.json"));
    await page.route(`${apiBase}/addresses?country=CA&maxSuggestions=10&searchTerm=297`, fulfillJson("addressSearch.json"));
    await page.route(`${apiBase}/addresses?country=CA&maxSuggestions=10&searchTerm=2975%20Jutland%20Rd%20Victoria,%20BC,%20V8T%205J9`, fulfillJson("addressSearch.json"));
    await page.route(`${apiBase}/addresses?country=CA&maxSuggestions=10&searchTerm=2975%20Jutland%20Rd`, fulfillJson("addressSearch.json"));
    await page.route(`${apiBase}/addresses/V8T5J9`, fulfillJson("address.json"));
    await page.route(`${apiBase}/codes/contact-types?page=0&size=250`, fulfillJson("roles.json"));
    await page.route(`${apiBase}/codes/client-types/I`, fulfillJson("clientTypeIndividual.json"));

    const testSubmissionFixture = testInfo.title.replace("should be ", "").replaceAll(" ", "-");
    const submission = loadFixture(`staffSubmit/${testSubmissionFixture}.json`);
    await page.route("**/api/clients/submissions/staff", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(submission) }),
    );
    await page.route("**/api/clients/matches", (route) =>
      route.fulfill({ status: 204, contentType: "application/json;charset=UTF-8" }),
    );

    await page.goto("/");
    await seedMockSession(page, {
      email: "uattest@gov.bc.ca",
      name: "Uat Test",
      provider: "idir",
      given_name: "James",
      family_name: "Baxter",
      "cognito:groups": ["CLIENT_ADMIN"],
    });
    await page.goto("/");
    await page.locator("#menu-list-staff-form").click();
    await expect(page.locator("h1")).toContainText("Create client");
  });

  test("should be success message", async ({ page }) => {
    await fillIndividual(page);
    await clickNext(page);
    await expect(page.getByRole("heading", { name: "Locations" })).toBeVisible();
    await fillLocation(page, 0);
    await clickNext(page);
    await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
    await fillContact(page, 0, {}, true);
    await clickNext(page);
    await expect(page.getByRole("heading", { name: "Review" })).toBeVisible();

    await page.locator("[data-test='wizard-submit-button']").click();
    await expect(page.locator("h1")).toContainText("New client 00123456 has been created!");
  });

  test("should be timeout message", async ({ page }) => {
    await fillIndividual(page);
    await clickNext(page);
    await fillLocation(page, 0);
    await clickNext(page);
    const contactData = await fillContact(page, 0, {}, true);
    await clickNext(page);

    await fillFormEntry(page, "cds-textarea", "error", { delayMS: 10, area: true });
    await page.locator("[data-test='wizard-submit-button']").click();
    await expect(page.locator("h1")).toContainText("This submission is being processed");
    await expect(page.getByText(`We’ll send the client number and submission details to ${contactData.emailAddress} when the process is complete.`)).toBeVisible();
    await expect(page.locator("cds-button[href='/submissions/4444']")).toBeVisible();
  });

  test("should be validation error message", async ({ page }) => {
    await fillIndividual(page, {
      identificationTypeValue: "Canadian passport",
      identificationProvinceValue: undefined,
      clientIdentification: "AB345678",
    });
    await clickNext(page);
    await fillLocation(page, 0);
    await clickNext(page);
    await fillContact(page, 0, {}, true);
    await clickNext(page);

    await page.locator("[data-test='wizard-submit-button']").click();
    const notification = page.locator("cds-actionable-notification");
    await expect(notification).toBeVisible();
    await expect(notification).toHaveAttribute("kind", "error");
    await expect(notification).toContainText("Your application could not be submitted:");
  });
});
