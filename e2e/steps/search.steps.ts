import { expect, type Page } from "@playwright/test";

import {
  budgetedPageGoto,
  connectionBudget,
  shouldBudgetPageLoad,
} from "../playwright/helpers/connection-budget.ts";
import { autocompleteById, cssAttrValue, fillById, selectOptionById, textMatcher } from "../playwright/helpers/form";
import { Before, Then, When } from "./fixtures";

// Ported from frontend/cypress/e2e/pages/SearchPage.cy.ts.
// No mocks: every step drives and asserts the real app. Request-shape assertions
// that depended on the interception registry were removed with it.

const base = process.env.BASE_URL ?? process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isLocalEnv = /localhost|127\.0\.0\.1/.test(base);

const searchBox = (page: Page) => page.locator("#search-box").first();

// ---------------------------------------------------------------------------
// Setup and typing
// ---------------------------------------------------------------------------

When("I open the client search page", async ({ page }) => {
  await budgetedPageGoto(
    page,
    "/",
    isLocalEnv ? undefined : { waitUntil: "domcontentloaded", timeout: 60_000 },
  );
  const menu = page.locator("#menu-list-search").first();
  await expect(menu).toBeVisible({ timeout: isLocalEnv ? 5_000 : 30_000 });
  await menu.click();
  await expect(page.locator("h1").filter({ hasText: "Client search" }).first()).toBeVisible({
    timeout: isLocalEnv ? 5_000 : 30_000,
  });
});

/** Types like Cypress `.type()`: appends to the current value, one key at a time. */
When("I type {string} in the search box", async ({ page }, text: string) => {
  const input = searchBox(page).locator("input").first();
  await input.focus();
  await input.press("End");
  await input.pressSequentially(text, { delay: 10 });
});

When("I replace the search box with {string}", async ({ page }, text: string) => {
  const input = searchBox(page).locator("input").first();
  await input.click();
  await input.fill("");
  await input.pressSequentially(text, { delay: 10 });
});

When("I press Enter in the search box", async ({ page }) => {
  await searchBox(page).locator("input").first().press("Enter");
});

When("I click the Search button", async ({ page }) => {
  await page.locator("#search-button").first().click();
});

// ---------------------------------------------------------------------------
// Autocomplete and table results
// ---------------------------------------------------------------------------

When("I click autocomplete result {string}", async ({ page }, clientNumber: string) => {
  await page.locator(`#search-box cds-combo-box-item[data-id="${cssAttrValue(clientNumber)}"] a`).first().click();
});

/** Real keyboard selection: walk the highlight with ArrowDown, confirm with
 *  Enter - the same user-faithful routine the generic autocomplete step uses
 *  (EGM A1/F-18: the previous body dispatched a synthetic component event,
 *  which tested app wiring, not the keyboard). */
When("I select autocomplete result {string} with keyboard", async ({ page }, clientNumber: string) => {
  const input = searchBox(page).locator("input").first();
  await input.click({ timeout: 10_000 });
  const target = searchBox(page)
    .locator(`cds-combo-box-item[data-id="${cssAttrValue(clientNumber)}"]`)
    .first();
  const isHighlighted = async (): Promise<boolean> => {
    const activeId = await input.getAttribute("aria-activedescendant");
    if (activeId) {
      const active = searchBox(page).locator(`[id="${cssAttrValue(activeId)}"]`).first();
      if ((await active.getAttribute("data-id").catch(() => null)) === clientNumber) return true;
    }
    return (
      (await target.getAttribute("highlighted").catch(() => null)) !== null ||
      (await target.getAttribute("active").catch(() => null)) !== null
    );
  };
  for (let step = 0; step < 25; step++) {
    if (await isHighlighted()) {
      await input.press("Enter", { timeout: 5_000 });
      return;
    }
    await input.press("ArrowDown", { timeout: 5_000 });
  }
  throw new Error(`Keyboard selection never highlighted autocomplete result "${clientNumber}" in 25 ArrowDown steps.`);
});

When("I go back", async ({ page }) => {
  if (shouldBudgetPageLoad()) await connectionBudget.beforePageLoad();
  await page.goBack();
});

Then("the search box should have value {string}", async ({ page }, value: string) => {
  await expect
    .poll(() => searchBox(page).evaluate((element) => (element as unknown as { value?: string }).value))
    .toBe(value);
});

const CLIENT_ROW = "cds-table cds-table-row";

Then("the table row link for {string} should overlay the row", async ({ page }, clientNumber: string) => {
  const row = page.locator(CLIENT_ROW).filter({ hasText: clientNumber }).first();
  const link = row.locator("a").first();
  await expect(link).toBeAttached();
  const [rowBox, linkBox] = await Promise.all([row.boundingBox(), link.boundingBox()]);
  expect(linkBox).toEqual(rowBox);
  const zIndex = await Promise.all([
    link.evaluate((el) => getComputedStyle(el).zIndex),
    row.evaluate((el) => getComputedStyle(el).zIndex),
  ]);
  expect(zIndex).toEqual(["1", "auto"]);
});

When("I click table result {string}", async ({ page }, clientNumber: string) => {
  await page.locator(CLIENT_ROW).filter({ hasText: clientNumber }).first().locator("a").first().click();
});

// ---------------------------------------------------------------------------
// Advanced search
// ---------------------------------------------------------------------------

When("I open advanced search", async ({ page }) => {
  await page.locator("#open-advanced-search-button").first().click();
});

When("I fill advanced search filters", async ({ page }) => {
  await fillById(page, "#clientName", "sample-clientName");
  await fillById(page, "#firstName", "sample-firstName");
  await fillById(page, "#middleName", "sample-middleName");
  // The dropdown item value is the DOM string `IDIR\JRYAN` (one backslash).
  await autocompleteById(page, "#userId", "jry", "IDIR\\JRYAN");
  await selectOptionById(page, "#clientIdType", "British Columbia Drivers Licence");
  await selectOptionById(page, "#clientIdType", "British Columbia Identification");
  await fillById(page, "#clientIdentification", "sample-clientIdentification");
  await selectOptionById(page, "#clientType", "Corporation");
  await selectOptionById(page, "#clientType", "Association");
  await selectOptionById(page, "#clientStatus", "Suspended");
  await selectOptionById(page, "#clientStatus", "Deactivated");
  await fillById(page, "#contactName", "sample-contactName");
  await fillById(page, "#emailAddress", "sample-emailAddress");
  await fillById(page, "#updatedFromDateYear", "2025");
  await fillById(page, "#updatedFromDateMonth", "04");
  await fillById(page, "#updatedFromDateDay", "15");
  await fillById(page, "#updatedToDateYear", "2026");
  await fillById(page, "#updatedToDateMonth", "04");
  await fillById(page, "#updatedToDateDay", "15");
});

When("I click advanced search", async ({ page }) => {
  await page.locator("#search-advanced-btn").first().click();
});

// ---------------------------------------------------------------------------
// Validation, errors and empty states
// ---------------------------------------------------------------------------

Then("I should see the search error {string}", async ({ page }, message: string) => {
  await expect(page.getByText(textMatcher(message)).first()).toBeVisible();
});

// The advanced form takes many sequential field steps; give those scenarios more time.
Before({ tags: "@slow" }, async ({ $testInfo }) => {
  $testInfo.setTimeout(120_000);
});
