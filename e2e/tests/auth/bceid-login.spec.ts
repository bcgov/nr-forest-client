import { test } from "@playwright/test";

import { credentials } from "../../playwright/env";
import { loginBceid } from "../../playwright/auth/login";

test.describe("BCeID login (deployed instance)", () => {
  test.setTimeout(120_000);

  test("logs in with BCeID via SSO", async ({ page }) => {
    const { username, password } = credentials().bceid;
    test.skip(!username || !password, "BCeID credentials are not configured.");
    await loginBceid(page, { username: username!, password: password! });
  });
});
