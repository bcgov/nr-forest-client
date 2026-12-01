import { expect, test } from "@playwright/test";

import { credentials } from "../../playwright/env";
import { fillSecret } from "../../playwright/auth/secrets";

const reached = async (stage: string, action: () => Promise<void>): Promise<void> => {
  test.info().annotations.push({ type: "auth-stage", description: stage });
  await test.step(stage, action);
};

test.describe("BCeID login (deployed instance)", () => {
  test.setTimeout(120_000);

  test("logs in with BCeID via SSO", async ({ page }) => {
    const { username, password } = credentials().bceid;
    test.skip(!username || !password, "BCeID credentials are not configured.");

    await reached("landing page (ref=external auto-login)", async () => {
      await page.goto("/landing?ref=external", { timeout: 30_000 });
      await page.waitForURL(/loginproxy|logon|clp-cgi|siteminder/i, {
        timeout: 60_000,
      });
    });

    // Handle Keycloak chooser if kc_idp_hint is not auto-bypassed.
    const chooser = page.getByRole("heading", { name: /Authenticate with:/i });
    if (await chooser.isVisible().catch(() => false)) {
      await reached("BCeID: Keycloak chooser - select Business BCeID", async () => {
        await page.getByRole("link", { name: /Business BCeID/i }).click();
        await page.waitForURL(/loginproxy|logon|clp-cgi|siteminder/i, {
          timeout: 60_000,
        });
      });
    }

    await reached("BCeID: SiteMinder logon", async () => {
      await expect(page.getByText(/SiteMinder|Log in/i).first()).toBeVisible({
        timeout: 30_000,
      });
    });

    await reached("BCeID: credentials submitted", async () => {
      const userField = page.locator("#user").first();
      const passwordField = page.locator("#password").first();
      await fillSecret(userField, username!);
      await fillSecret(passwordField, password!);
      await page
        .locator('input[type="submit"], button[type="submit"]')
        .first()
        .click({ timeout: 30_000 });
    });

    await reached("app redirect / logged in", async () => {
      await page.waitForURL(
        (url) =>
          /\/(new-client|new-client-bcsc|dashboard|search|clients)/.test(
            url.pathname,
          ),
        { timeout: 60_000 },
      );
      await expect(page.locator("[data-id='logout-btn']").first()).toBeVisible({
        timeout: 30_000,
      });
    });
  });
});
