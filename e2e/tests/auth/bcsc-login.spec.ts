import { test } from "@playwright/test";

import { credentials } from "../../playwright/env";
import { loginBcsc } from "../../playwright/auth/login";

test.describe("BCSC login (deployed instance)", () => {
  test.setTimeout(180_000);

  test("logs in with BC Services Card (test username/password)", async ({ page }) => {
    const { username, password } = credentials().bcsc;
    test.skip(!username || !password, "BCSC credentials are not configured.");
    await loginBcsc(page, { username: username!, password: password! });
  });
});
