import { test } from "@playwright/test";

import { credentials } from "../../playwright/env";
import { loginIdir } from "../../playwright/auth/login";

test.describe("IDIR login (deployed instance)", () => {
  test.setTimeout(240_000);

  test("logs in with IDIR via SSO/MFA", async ({ page }) => {
    const { username, password, totpSecret } = credentials().idir;
    test.skip(!username || !password, "IDIR credentials are not configured.");
    await loginIdir(page, { username: username!, password: password!, totpSecret });
  });
});
