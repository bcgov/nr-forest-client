import { expect, type Page } from "@playwright/test";

import { installStub, readFixtureJson, waitForAlias } from "../playwright/helpers/api-mocks";
import { autocompleteById, cssAttrValue, fillById, selectOptionById, textMatcher } from "../playwright/helpers/form";
import { Given, Then, When } from "./fixtures";

// Ported from frontend/cypress/e2e/pages/FormStaffPageSubmission.cy.ts

type Data = Record<string, string | undefined>;

const clickNext = async (page: Page): Promise<void> => {
  const next = page.locator("[data-test='wizard-next-button']");
  await expect(next.locator("button")).toBeEnabled();
  await next.click();
};

const expectHeading = async (page: Page, text: string): Promise<void> => {
  await expect(page.locator("h2").filter({ hasText: textMatcher(text) }).first()).toBeVisible();
};

const fillIndividual = async (page: Page, overrides: Data = {}): Promise<void> => {
  const data: Data = { ...readFixtureJson<Data>("testdata/individualBaseData.json"), ...overrides };
  await selectOptionById(page, "#clientType", "Individual");
  await fillById(page, "#firstName", data.firstName!);
  await fillById(page, "#middleName", data.middleName!);
  await fillById(page, "#lastName", data.lastName!);
  await selectOptionById(page, "#identificationType", data.identificationTypeValue!);
  if (data.identificationProvinceValue) {
    await selectOptionById(page, "#identificationProvince", data.identificationProvinceValue);
  }
  await fillById(page, "#clientIdentification", data.clientIdentification!);
  await fillById(page, "#birthdateYear", data.birthdateYear!);
  await fillById(page, "#birthdateMonth", data.birthdateMonth!);
  await fillById(page, "#birthdateDay", data.birthdateDay!);
};

const fillLocation = async (page: Page, index: number): Promise<void> => {
  const data = readFixtureJson<Data>("testdata/locationBaseData.json");
  await autocompleteById(page, `#addr_${index}`, data.addr!, data.addressId!);
};

/** Contact without the name fields (Cypress fillContactWithoutName). */
const fillContactWithoutName = async (page: Page, index = 0): Promise<Data> => {
  const data = readFixtureJson<Data>("testdata/contactBaseData.json");
  await fillById(page, `#emailAddress_${index}`, data.emailAddress!);
  await fillById(page, `#businessPhoneNumber_${index}`, data.businessPhoneNumber!);
  await fillById(page, `#secondaryPhoneNumber_${index}`, data.secondaryPhoneNumber!);
  await fillById(page, `#faxNumber_${index}`, data.faxNumber!);
  await waitForAlias(page, "getRoles");
  await selectOptionById(page, `#role_${index}`, data.role!);
  await selectOptionById(page, `#addressname_${index}`, data.addressname!);
  return data;
};

Given("the staff submission responds with {string}", async ({ page }, fixtureName: string) => {
  await installStub(page, {
    alias: "submitForm",
    method: "POST",
    url: "**/api/clients/submissions/staff",
    response: `staffSubmit/${fixtureName}.json`,
  });
});

Given("I open the staff Create client form", async ({ page }) => {
  const menu = page.locator("#menu-list-staff-form").first();
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(page.locator("h1").filter({ hasText: textMatcher("Create client") }).first()).toBeVisible();
});

When("I fill the staff individual client form with default data", async ({ page }) => {
  await fillIndividual(page);
});

When("I fill the staff individual client form with passport data", async ({ page }) => {
  await fillIndividual(page, {
    identificationTypeValue: "Canadian passport",
    identificationProvinceValue: undefined,
    clientIdentification: "AB345678",
  });
});

When("I proceed through staff locations and contacts to review", async ({ page }) => {
  await clickNext(page);
  await expectHeading(page, "Locations");
  await fillLocation(page, 0);
  await clickNext(page);
  await expectHeading(page, "Contacts");
  await fillContactWithoutName(page);
  await clickNext(page);
  await expectHeading(page, "Review");
});

When("I fill staff review notes with {string}", async ({ page }, notes: string) => {
  const textarea = page.locator("cds-textarea").locator("textarea").first();
  await textarea.fill(notes);
  await textarea.blur();
});

When("I submit the staff form", async ({ page }) => {
  await page.locator("[data-test='wizard-submit-button']").click();
  await waitForAlias(page, "submitForm");
});

Then("I should see submission timeout email for the contact", async ({ page }) => {
  const { emailAddress } = readFixtureJson<Data>("testdata/contactBaseData.json");
  await expect(
    page.getByText(textMatcher(`We’ll send the client number and submission details to ${emailAddress} when the process is complete.`)).first(),
  ).toBeVisible({ timeout: 30_000 });
});

Then("I should see submission link {string}", async ({ page }, href: string) => {
  await expect(page.locator(`cds-button[href="${cssAttrValue(href)}"]`).first()).toBeAttached();
});

Then("I should see an error notification containing {string}", async ({ page }, text: string) => {
  const title = page.locator(
    "cds-actionable-notification[kind='error'] div.cds--actionable-notification__details div.cds--actionable-notification__text-wrapper div.cds--actionable-notification__content div.cds--actionable-notification__title",
  );
  await expect(title.first()).toBeVisible({ timeout: 30_000 });
  await expect(title.first()).toContainText(text);
});
