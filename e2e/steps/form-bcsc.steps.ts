import { expect, type Page } from "@playwright/test";

import { seedMockSession } from "../playwright/auth/mock-session";
import { installStub } from "../playwright/helpers/api-mocks";
import { fillById } from "../playwright/helpers/form";
import { Given, When } from "./fixtures";

// Ported from frontend/cypress/e2e/pages/FormBCSCPage.cy.ts

const openNewContact = async (page: Page): Promise<void> => {
  const add = page.locator(".form-steps-section > [kind='tertiary']").first();
  await expect(add).toBeVisible();
  await add.click();
};

const chooseRole = async (page: Page, index: number): Promise<void> => {
  const role = page.locator(`#role_${index}`).first();
  await expect(role).toBeVisible();
  await role.locator("input").first().click();
  await role.locator("cds-combo-box-item").first().click();
};

const fillContactDetails = async (
  page: Page,
  index: number,
  { lastName, email, phone }: { lastName: string; email: string; phone: string },
): Promise<void> => {
  await chooseRole(page, index);
  await fillById(page, `#lastName_${index}`, lastName);
  await fillById(page, `#email_${index}`, email);
  await fillById(page, `#phoneNumber_${index}`, phone);
};

// Cypress cy.login with the BCSC identity provider and the profile fields the form reads.
Given(
  "I am logged in as {string} user {string} with provider {string}",
  async ({ page, ctx }, _providerLabel: string, email: string, provider: string) => {
    ctx.idir = false;
    await seedMockSession(page, {
      email,
      name: "Uat Test",
      provider,
      given_name: "James",
      family_name: "Baxter",
      address: {
        formatted: JSON.stringify({
          street_address: "4000 SEYMOUR PLACE",
          country: "CA",
          locality: "VICTORIA",
          region: "BC",
          postal_code: "V8Z 1C8",
        }),
      },
      birthdate: "1986-11-12",
    } as any);
  },
);

Given("BCSC submission will fail", async ({ page }) => {
  await installStub(page, {
    alias: "submitForm",
    method: "POST",
    url: "**/api/clients/submissions",
    status: 400,
    body: [],
    delayMs: 1000,
  });
});

When(
  "I add a new BCSC contact with first name {string} last name {string} email {string} phone {string}",
  async ({ page }, firstName: string, lastName: string, email: string, phone: string) => {
    await openNewContact(page);
    await chooseRole(page, 1);
    await fillById(page, "#firstName_1", firstName);
    await fillById(page, "#lastName_1", lastName);
    await fillById(page, "#email_1", email);
    await fillById(page, "#phoneNumber_1", phone);
  },
);

When(
  "I add BCSC contact placeholder at index {int} with first name {string}",
  async ({ page }, index: number, firstName: string) => {
    await openNewContact(page);
    await fillById(page, `#firstName_${index}`, firstName);
  },
);

When(
  "I fill BCSC contact {string} details with last name {string} email {string} phone {string}",
  async ({ page }, index: string, lastName: string, email: string, phone: string) => {
    await fillContactDetails(page, Number(index), { lastName, email, phone });
  },
);

When("I delete contact {string} and confirm", async ({ page }, index: string) => {
  await page.locator(`#deleteContact_${index}`).click();
  await page.locator("#modal-global > cds-modal-footer > .cds--modal-submit-btn").click();
});
