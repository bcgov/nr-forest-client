import { expect } from "@playwright/test";

import { hitCount, installStub, lastHit, readFixtureJson, waitForAlias } from "../playwright/helpers/api-mocks";
import { Given, Then, When } from "./fixtures";

const SUBMISSION_ID = "1d676db1-7b48-4ed3-bdd3-10718bb39c5b";
const SUBMISSION_URL = `**/api/clients/submissions/${SUBMISSION_ID}`;

type SubmissionCase = {
  name: string;
  fixture: string;
  approved: boolean;
  clientNumber?: string;
  goodStanding?: boolean;
  incorporationName?: string;
  registrationNumber?: string;
  contact?: string;
};

const testCases = readFixtureJson<SubmissionCase[]>("test-cases-review-submissions.json");

const installSubmissionFixture = async (page: any, fixture: string, alias = "loadSubmission") => {
  await installStub(page, {
    alias,
    method: "GET",
    url: SUBMISSION_URL,
    fixture,
  });
};

Given("the submission review loads fixture {string}", async ({ page }, fixture: string) => {
  await installSubmissionFixture(page, fixture);
});

When("I open the submission review", async ({ page }) => {
  // Intent-based row click: SubmissionListPage binds @click="selectEntry(row)"
  // on cds-table-row. The previous `[sort-id="0"] > :nth-child(2)` depended on
  // @carbon/web-components' internal sort-id attribute reflection on header
  // cells - invisible in app source, dead on a library bump (EGM E2/F-12/V-01).
  await page.locator("#submissions-table cds-table-row").first().click();
});

Then("the submission status should be {string}", async ({ page }, status: string) => {
  await waitForAlias(page, "loadSubmission");
  await expect
    .poll(() => (lastHit(page, "loadSubmission")?.body as any)?.submissionStatus)
    .toBe(status);
});

Then("the {string} action button should be disabled", async ({ page }, label: string) => {
  await expect(page.locator("cds-button").filter({ hasText: label }).first()).toHaveAttribute("disabled", "");
});

Then("the submission review should match the {string} case", async ({ page }, name: string) => {
  const testCase = testCases.find((item) => item.name === name);
  if (!testCase) throw new Error(`Unknown submission review case: ${name}`);

  if (testCase.approved) {
    await expect(page.locator('[data-testid="subtitle"]').first()).toContainText("Check this new client data");
    await expect(page.locator("cds-actionable-notification").first()).toContainText(
      "No matching client records or BC Registries standing issues were found. Review the details in the read-only version below.",
    );
    await expect(page.locator(".grouping-10 > :nth-child(2) > .body-compact-01").first()).toContainText(
      testCase.clientNumber ?? "",
    );
    await expect(page.locator("cds-tag > span").first()).toContainText("Approved");
    return;
  }

  await expect(page.locator('[data-testid="subtitle"]').first()).toContainText(
    "Check and manage this submission for a new client number",
  );

  if (testCase.goodStanding) {
    await expect(page.locator("cds-actionable-notification").filter({ hasText: "Check this client's standing with" }).first()).toBeVisible();
  }

  const matchingMessages: string[] = [];
  if (testCase.incorporationName) {
    matchingMessages.push(
      `Possible match with existing business name and/or ID - Client number: ${testCase.incorporationName}`,
    );
  }
  if (testCase.registrationNumber) {
    matchingMessages.push(
      `Partial match on registration number - Client number: ${testCase.registrationNumber}`,
    );
  }
  if (testCase.contact) {
    matchingMessages.push(`Matching one or more contacts - Client number: ${testCase.contact}`);
  }
  if (matchingMessages.length > 0) {
    const notification = page.locator("cds-actionable-notification").filter({
      hasText: "Review their information in the Forests Client Management System to determine if this submission should be approved or rejected:",
    }).first();
    await expect(notification).toBeVisible();
    for (const message of matchingMessages) {
      await expect(notification).toContainText(message);
    }
  }

  await expect(page.locator("cds-tag > span").first()).toContainText("New");
  await expect(page.locator('.grouping-15 > [kind="primary"]').first()).toBeVisible();
  await expect(page.locator('.grouping-15 > [kind="danger--tertiary"]').first()).toBeVisible();
});

// Staff-pending refresh: first GET pending, subsequent GETs completed (bounded polling).

Given("the staff-pending submission review is configured", async ({ page }) => {
  let servedCompleted = false;
  await installStub(page, {
    alias: "loadSubmission",
    method: "GET",
    url: "**/api/clients/submissions/4444",
    reply: () => ({
      status: 200,
      body: readFixtureJson(
        servedCompleted ? "test-case-review-staff-completed.json" : "test-case-review-staff-pending.json",
      ),
    }),
  });
});

When("the staff-pending submission becomes completed", async ({ page }) => {
  // The next poll (or reload) should observe the completed fixture. Flip happens
  // by recording that we've already served the pending response at least once.
  // The stub reply above returns pending until we mark completed; we can't mutate
  // closure from here, so we install a completed override as a higher-priority route.
  await installStub(page, {
    alias: "loadSubmission",
    method: "GET",
    url: "**/api/clients/submissions/4444",
    reply: () => ({ status: 200, body: readFixtureJson("test-case-review-staff-completed.json") }),
  });
});

Then("the client number should be refreshed to {string}", async ({ page }, clientNumber: string) => {
  // Bounded polling: wait for the UI to reflect the refreshed submission, not a fixed sleep.
  await expect(page.locator(".grouping-10 > :nth-child(2) > .body-compact-01").first()).toContainText(
    clientNumber,
    { timeout: 15_000 },
  );
  await expect
    .poll(() => (lastHit(page, "loadSubmission")?.body as any)?.business?.clientNumber, { timeout: 15_000 })
    .toBe(clientNumber);
});

// Approve/reject actions

Given("the submission action responds with {int}", async ({ page }, statusCode: number) => {
  await installStub(page, {
    alias: "action",
    method: "POST",
    url: "**/api/clients/submissions/*",
    status: statusCode,
    delayMs: 500,
    body: {},
  });
});

When("I open the {string} modal", async ({ page }, buttonLabel: string) => {
  await page.locator("cds-button").filter({ hasText: buttonLabel }).first().click();
});

When("I click the submission action {string}", async ({ page }, buttonLabel: string) => {
  await page.locator("cds-button").filter({ hasText: buttonLabel }).first().click();
});

When("I confirm the submission action {string} with {string}", async ({ page }, action: string, buttonLabel: string) => {
  if (action === "reject") {
    await page.locator("#reject_reason_id").locator("[part='trigger-button']").first().click();
    await page.locator('[data-id="goodstanding"]').first().click();
  }
  await page.locator("cds-modal-footer-button").filter({ hasText: buttonLabel }).first().click();
});

Then(
  "the submission action buttons should be in {string} state for {string}",
  async ({ page }, outcome: string, action: string) => {
    const approveLabel = "Approve submission";
    const rejectLabel = "Reject submission";

    if (outcome === "submitted-200") {
      // All action buttons disabled while request is in flight / after submit.
      for (const label of [approveLabel, rejectLabel]) {
        await expect(page.locator("cds-button").filter({ hasText: label }).first()).toHaveAttribute("disabled", "");
        await expect(page.locator("cds-modal-footer-button").filter({ hasText: label }).first()).toHaveAttribute("disabled", "");
      }
      await waitForAlias(page, "action");
      await expect(page.getByText("Submission", { exact: false }).first()).toBeVisible();
      await expect(page.locator("h1").first()).toContainText("Submissions");
      await expect(page.locator(".body-compact-01").first()).toContainText("Check and manage client submissions");
      return;
    }

    if (outcome === "reenabled-400") {
      await waitForAlias(page, "action");
      await expect(page.locator("cds-button").filter({ hasText: approveLabel }).first()).not.toHaveAttribute("disabled", "");
      await expect(page.locator("cds-modal-footer-button").filter({ hasText: approveLabel }).first()).not.toHaveAttribute("disabled", "");
      await expect(page.locator("cds-button").filter({ hasText: rejectLabel }).first()).not.toHaveAttribute("disabled", "");
      const rejectReason = page.locator("#reject_reason_id");
      if (action === "reject") {
        await expect(rejectReason).not.toHaveJSProperty("value", "");
        await expect(page.locator("cds-modal-footer-button").filter({ hasText: rejectLabel }).first()).not.toHaveAttribute("disabled", "");
      } else {
        await expect(rejectReason).toHaveJSProperty("value", "");
        await expect(page.locator("cds-modal-footer-button").filter({ hasText: rejectLabel }).first()).toHaveAttribute("disabled", "");
      }
      return;
    }

    if (outcome === "conflict-409") {
      await waitForAlias(page, "action");
      await expect(page.locator("cds-button").filter({ hasText: approveLabel }).first()).toHaveAttribute("disabled", "");
      await expect(page.locator("cds-modal-footer-button").filter({ hasText: approveLabel }).first()).toHaveAttribute("disabled", "");
      await expect(page.locator("cds-button").filter({ hasText: rejectLabel }).first()).toHaveAttribute("disabled", "");
      await expect(page.locator("cds-modal-footer-button").filter({ hasText: rejectLabel }).first()).toHaveAttribute("disabled", "");
      return;
    }

    throw new Error(`Unknown submission action outcome: ${outcome}`);
  },
);

Then("I should see the submission conflict message", async ({ page }) => {
  await waitForAlias(page, "action");
  await expect(page.locator("cds-actionable-notification").first()).toContainText("Submission already approved or rejected");
});

Then("the client summary should show client type {string} and birthdate", async ({ page }, clientType: string) => {
  const summary = page.locator("h2").filter({ hasText: "Client summary" }).first().locator("..");
  const clientTypeGroup = summary.locator(".grouping-11").filter({ hasText: "Client type" }).first();
  await expect(clientTypeGroup).toContainText(clientType);
  await expect(summary.getByText("Birthdate").first()).toBeVisible();
});
