import { expect, test } from "@playwright/test";

import { credentials } from "../../playwright/env";
import { fillSecret } from "../../playwright/auth/secrets";

const reached = async (stage: string, action: () => Promise<void>): Promise<void> => {
  test.info().annotations.push({ type: "auth-stage", description: stage });
  await test.step(stage, action);
};

const warn = (message: string): void => {
  test.info().annotations.push({ type: "warning", description: message });
};

test.describe("BCSC login (deployed instance)", () => {
  test.setTimeout(180_000);

  test("logs in with BC Services Card (test username/password)", async ({
    page,
  }) => {
    const { username, password } = credentials().bcsc;
    test.skip(!username || !password, "BCSC credentials are not configured.");
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));

    await reached("landing page (ref=individual auto-login)", async () => {
      await page.goto("/landing?ref=individual", { timeout: 30_000 });
      await page.waitForURL(/loginproxy|idtest\.gov\.bc\.ca/i, {
        timeout: 60_000,
      });
    });

    // Handle Keycloak chooser if kc_idp_hint is not auto-bypassed.
    const chooser = page.getByRole("heading", { name: /Authenticate with:/i });
    if (await chooser.isVisible().catch(() => false)) {
      warn(
        "BCSC hit Keycloak chooser - kc_idp_hint may be missing/wrong or deploy not updated; using fallback link click.",
      );
      await reached("BCSC: Keycloak chooser - select BC Services Card", async () => {
        await page.getByRole("link", { name: /BC Services Card/i }).click();
      });
    }

    await reached("BCSC: idtest entry page", async () => {
      await page.waitForURL(/idtest\.gov\.bc\.ca/i, { timeout: 60_000 });
      await expect(
        page.getByRole("heading", { level: 1, name: /Log in to/i }).first(),
      ).toBeVisible({ timeout: 30_000 });
    });

    // "Test with username and password" option on idtest entry page.
    const testLoginBtn = page.getByRole("button", {
      name: /Test with username and password/i,
    });
    if (await testLoginBtn.isVisible().catch(() => false)) {
      await reached("BCSC: select test username/password login", async () => {
        await testLoginBtn.click();
      });
    }

    await reached("BCSC: credentials submitted", async () => {
      const userField = page
        .getByRole("textbox", { name: /Email or username/i })
        .first();
      const passwordField = page
        .getByRole("textbox", { name: /Password/i })
        .first();
      await expect(userField).toBeVisible({ timeout: 30_000 });
      await fillSecret(userField, username!);
      await fillSecret(passwordField, password!);
      await page.getByRole("button", { name: "Continue" }).click({ timeout: 30_000 });
    });

    await reached("app redirect / logged in", async () => {
      const appUrl = (url: URL) =>
        /\/(new-client-bcsc|new-client|dashboard|search|clients)/.test(
          url.pathname,
        );
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        const current = new URL(page.url());
        if (appUrl(current)) break;
        if (current.pathname === "/error" || current.pathname.includes("unauthorized")) {
          console.log("[bcsc-debug] landed on error page", current.pathname);
          break;
        }
        if (/idtest\.gov\.bc\.ca/.test(page.url())) {
          const agreeCheckbox = page.getByRole("checkbox", {
            name: /I agree.*Terms of Use/i,
          });
          if (await agreeCheckbox.isVisible().catch(() => false)) {
            if (!(await agreeCheckbox.isChecked().catch(() => false))) {
              test.info().annotations.push({
                type: "auth-stage",
                description: "BCSC: idtest Terms of Use agreement",
              });
              await agreeCheckbox.check({ timeout: 10_000 }).catch(() => undefined);
            }
          }
          const reviewContinue = page.getByRole("button", { name: "Continue" });
          if (await reviewContinue.isVisible().catch(() => false)) {
            test.info().annotations.push({
              type: "auth-stage",
              description: "BCSC: idtest continue",
            });
            await reviewContinue.click({ timeout: 30_000 }).catch(() => undefined);
          }
        }
        await page.waitForTimeout(1000);
      }
      await page.waitForURL(appUrl, { timeout: 30_000 });
      await expect(page.locator("[data-id='logout-btn']").first()).toBeVisible({
        timeout: 30_000,
      });
    });
  });
});
