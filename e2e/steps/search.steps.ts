import { expect, type Page } from "@playwright/test";

import { installStub, hitCount, lastHit, waitForAlias, waitForHitCount } from "../playwright/helpers/api-mocks";
import {
  budgetedPageGoto,
  connectionBudget,
  shouldBudgetPageLoad,
} from "../playwright/helpers/connection-budget.ts";
import { autocompleteById, cssAttrValue, fillById, selectOptionById, textMatcher } from "../playwright/helpers/form";
import { Before, Given, Then, When } from "./fixtures";

// Ported from frontend/cypress/e2e/pages/SearchPage.cy.ts

/** Deliberate wait: the search box debounces input and Cypress waited the same way. */
const DEBOUNCE_MS = 500;

const base = process.env.BASE_URL ?? process.env.E2E_BASE_URL ?? "http://localhost:3000";
const isLocalEnv = /localhost|127\.0\.0\.1/.test(base);

const searchBox = (page: Page) => page.locator("#search-box").first();

type ClientRow = { clientNumber: string; clientAcronym?: string | null };

/** The search endpoints answer either an array or a paged envelope. */
const rowsOf = (body: unknown): ClientRow[] => {
  if (Array.isArray(body)) return body as ClientRow[];
  const envelope = (body ?? {}) as { items?: ClientRow[]; results?: ClientRow[]; data?: ClientRow[] };
  return envelope.items ?? envelope.results ?? envelope.data ?? [];
};

const expectLastResponse = (page: Page, alias: string): ClientRow[] => {
  const hit = lastHit(page, alias);
  if (!hit) throw new Error(`@${alias} has not been hit`);
  const rows = rowsOf(hit.body);
  expect(rows.length, `@${alias} returned rows`).toBeGreaterThan(0);
  return rows;
};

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
// Request assertions (api-mocks registry instead of Cypress counters)
// ---------------------------------------------------------------------------

Then("the {string} API should have been called {int} time(s)", async ({ page }, alias: string, count: number) => {
  await waitForHitCount(page, alias, count);
});

/** Cypress waited 100 ms (or the debounce) to prove no duplicate call follows.
 *  Proving ABSENCE over a window genuinely requires observing the window -
 *  a locator poll would pass at tick 0. What we remove is the double wait:
 *  settle to the expected count first (EGM F-10), then observe one debounce
 *  window, then assert with the alias named in the failure message. */
Then(
  "the {string} API should have been called {int} time(s) after the debounce",
  async ({ page }, alias: string, count: number) => {
    await waitForHitCount(page, alias, count);
    await page.waitForTimeout(DEBOUNCE_MS); // absence-observation window, see above
    expect(hitCount(page, alias), `${alias}: expected exactly ${count} call(s) within the debounce window`).toBe(count);
  },
);

Then("no {string} API call should be made", async ({ page }, alias: string) => {
  await page.waitForTimeout(DEBOUNCE_MS); // absence-observation window
  expect(hitCount(page, alias), `expected no ${alias} calls, saw ${hitCount(page, alias)}`).toBe(0);
});

Then("the {string} API should have been called with keyword {string}", async ({ page }, alias: string, keyword: string) => {
  await waitForAlias(page, alias);
  await expect
    .poll(() => new URL(lastHit(page, alias)!.url).searchParams.get("keyword"))
    .toBe(keyword);
});

Then(
  "the {string} API should have been called with keyword {string} and page {string}",
  async ({ page }, alias: string, keyword: string, pageNumber: string) => {
    await waitForAlias(page, alias);
    await expect
      .poll(() => {
        const params = new URL(lastHit(page, alias)!.url).searchParams;
        return `${params.get("keyword")}|${params.get("page")}`;
      })
      .toBe(`${keyword}|${pageNumber}`);
  },
);

// ---------------------------------------------------------------------------
// Autocomplete and table results
// ---------------------------------------------------------------------------

Then("autocomplete results should match the last {string} response", async ({ page }, alias: string) => {
  const rows = expectLastResponse(page, alias);
  const items = page.locator("#search-box cds-combo-box-item");
  await expect(items).toHaveCount(rows.length);
  for (const [index, client] of rows.entries()) {
    await expect(items.nth(index)).toHaveAttribute("data-id", client.clientNumber);
  }
});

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

Then("table results should match the last {string} response", async ({ page }, alias: string) => {
  const rows = expectLastResponse(page, alias);
  const tableRows = page.locator(CLIENT_ROW);
  await expect(tableRows).toHaveCount(rows.length);
  for (const [index, client] of rows.entries()) {
    const row = tableRows.nth(index);
    await expect(row).toContainText(client.clientNumber);
    // Only the first client has an acronym; the rest show "-".
    const expected = index === 0 ? (client.clientAcronym ?? "") : "-";
    await expect(row.locator("cds-table-cell:nth-child(3)")).toContainText(expected);
  }
});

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

Given("the advanced search returns one client", async ({ page }) => {
  await installStub(page, {
    alias: "advancedSearch",
    method: "POST",
    url: "**/api/clients/advanced-search",
    status: 200,
    headers: { "x-total-count": "1" },
    body: [
      {
        clientNumber: "00200351",
        clientAcronym: "GEOTIRS",
        clientFullName: "",
        clientType: "Corporation",
        city: " ",
        clientStatus: "Active",
      },
    ],
  });
});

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

Then("the advanced search POST body should include CSV filter values", async ({ page }) => {
  await waitForAlias(page, "advancedSearch");
  const hit = lastHit(page, "advancedSearch")!;
  expect(hit.method).toBe("POST");
  expect(JSON.parse(hit.postData ?? "{}")).toMatchObject({
    clientName: "sample-clientName",
    firstName: "sample-firstName",
    middleName: "sample-middleName",
    userId: "IDIR\\JRYAN",
    clientIdType: "BCDL,BCID",
    clientIdentification: "sample-clientIdentification",
    clientType: "A,C",
    clientStatus: "DAC,SPN",
    contactName: "sample-contactName",
    emailAddress: "sample-emailAddress",
    updatedFromDate: "2025-04-15",
    updatedToDate: "2026-04-15",
  });
});

// ---------------------------------------------------------------------------
// Validation, errors and empty states
// ---------------------------------------------------------------------------

Then("I should see the search error {string}", async ({ page }, message: string) => {
  await expect(page.getByText(textMatcher(message)).first()).toBeVisible();
});

Given("the search API returns fixture {string} for an empty keyword", async ({ page }, fixture: string) => {
  await installStub(page, {
    alias: "emptySearch",
    method: "GET",
    url: "**/api/clients/search",
    when: (url) => url.searchParams.get("keyword") === "",
    fixture,
    headers: { "x-total-count": "5" },
  });
});

// The advanced form takes many sequential field steps; give those scenarios more time.
Before({ tags: "@slow" }, async ({ $testInfo }) => {
  $testInfo.setTimeout(120_000);
});
