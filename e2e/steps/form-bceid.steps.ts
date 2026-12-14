import { expect, test } from "@playwright/test";

import { cssAttrValue, fieldHost, fillById } from "../playwright/helpers/form";
import { Then, When } from "./fixtures";

// Ported from frontend/cypress/e2e/pages/FormBCeIDPage.cy.ts

When("I search business name {string}", async ({ page }, name: string) => {
  const input = page.locator("#business").first().locator("input").first();
  await expect(input).toBeVisible();
  await input.pressSequentially(name);
});

When("I select business {string}", async ({ page }, code: string) => {
  await page.locator(`cds-combo-box-item[data-id="${cssAttrValue(code)}"]`).first().click();
});

When("I fill birthdate {string} {string} {string}", async ({ page }, year: string, month: string, day: string) => {
  await fillById(page, "#birthdateYear", year);
  await fillById(page, "#birthdateMonth", month);
  await fillById(page, "#birthdateDay", day);
});

Then("the wizard steps should be arranged {word}", async ({ page }, orientation: string) => {
  // The status region repeats "Step N" off-screen; only the visible indicator labels count.
  const steps = ["Step 1", "Step 2", "Step 3", "Step 4"].map((label) =>
    page.getByText(label, { exact: true }).filter({ visible: true }).first(),
  );
  for (const step of steps) {
    await expect(step).toBeVisible();
  }
  const boxes = await Promise.all(steps.map((step) => step.boundingBox()));
  const rects = boxes.map((box) => {
    if (!box) throw new Error("Wizard step is not rendered");
    return { left: box.x, top: box.y };
  });
  const [first] = rects;
  // Horizontal: one row (equal top) with left edges increasing. Vertical: one column.
  const shared = orientation === "horizontal" ? "top" : "left";
  const moving = orientation === "horizontal" ? "left" : "top";
  expect(
    rects.every((rect) => rect[shared] === first[shared]),
    `steps should share the same ${shared}`,
  ).toBe(true);
  expect(
    rects.every((rect, index) => index === 0 || rect[moving] > rects[index - 1][moving]),
    `steps should advance along ${moving}`,
  ).toBe(true);
});

When(
  "I skip this scenario when a known BCeID data blocker is present",
  async ({ page }) => {
    const inProgress = page.getByText(
      "It looks like the client you're trying to create already has a submission in progress.",
    );
    const clientExists = page
      .getByText("Client already exists")
      .or(page.getByRole("button", { name: "Receive email and logout" }));
    // The following step types into "Year"; its appearance means the form
    // booted without a blocker, so the probe costs zero on the happy path
    // (EGM F-11: the old wall-clock loop burned 20 s every run).
    // Resolves `data-test="field-birthdateYear"` on any build from `adc9fc51d` on:
    // BusinessInformationWizardStep.vue:576 passes `id="birthdate"` and DateInputPart
    // composes the part id as parentId + "Year" (:32) before emitting the key (:100),
    // so no special case is needed here. On an older build the key matches nothing and
    // `fieldHost` falls through to the same label arm as before, leaving the race timing
    // below unchanged either way.
    const formReady = await fieldHost(page, "Year");
    const outcome = await Promise.race([
      inProgress.first().waitFor({ state: "visible", timeout: 20_000 }).then(() => "inProgress" as const),
      clientExists.first().waitFor({ state: "visible", timeout: 20_000 }).then(() => "clientExists" as const),
      formReady.waitFor({ state: "visible", timeout: 20_000 }).then(() => "ready" as const),
      new Promise<"none">((resolve) => setTimeout(() => resolve("none"), 20_000)),
    ]).catch(() => "none" as const);

    if (outcome === "inProgress") {
      test.skip(
        true,
        "in-progress submission exists for the BCeID test identity; needs env data reset",
      );
    }
    if (outcome === "clientExists") {
      test.skip(
        true,
        "BCeID test business already has a client number in this environment; needs env data reset or a dedicated test identity",
      );
    }
  },
);
