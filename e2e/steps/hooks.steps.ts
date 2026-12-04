import { expect } from "@playwright/test";

import { baseURL } from "../playwright/env";
import { budgetedPageGoto } from "../playwright/helpers/connection-budget";
import {
  isLoggedIn,
  loginBcsc,
  loginBceid,
  loginIdir,
  type LoginCredentials,
} from "../playwright/auth/login";
import {
  invalidateSsoSession,
  saveSsoSession,
  tryRestoreSsoSession,
  withProviderLock,
} from "../playwright/auth/session-cache";
import { credentials } from "../playwright/env";
import { After, Before } from "./fixtures";

// Ported from cypress/cypress/support/step_definitions/loginsHooks.ts.
// Real SSO logins (D-006): credentials come from env, never from feature files.
// Worker-scoped SSO session reuse: cache survives across scenarios in the same
// worker when the session is still logged in at After-hook time.

type LoginKind = "editor" | "admin" | "viewer" | "bceid" | "bcsc";

const requireCredentials = (kind: LoginKind): LoginCredentials => {
  const { username, password, ...rest } = credentials()[kind] as LoginCredentials;
  if (!username || !password) {
    throw new Error(`Username or password for ${kind} not found.`);
  }
  return { username, password, ...rest };
};

const waitForHeader = async (page: import("@playwright/test").Page) => {
  await expect(page.locator("cds-header").first()).toBeVisible({ timeout: 30_000 });
};

const isLogoutsFeature = (filePath: string): boolean =>
  filePath.replace(/\\/g, "/").includes("logouts.feature");

const isLocalBaseUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseURL);

Before(async ({ $testInfo }) => {
  if (!isLocalBaseUrl) $testInfo.setTimeout(Math.max($testInfo.timeout, 90_000));
});

const annotate = (testInfo: { annotations: Array<{ type: string; description?: string }> }, type: string, description: string) => {
  testInfo.annotations.push({ type, description });
};

const performFreshLogin = async (
  page: import("@playwright/test").Page,
  kind: LoginKind,
): Promise<void> => {
  const creds = requireCredentials(kind);
  if (kind === "editor" || kind === "admin" || kind === "viewer") {
    await loginIdir(page, creds);
  } else if (kind === "bceid") {
    await loginBceid(page, creds);
  } else {
    await loginBcsc(page, creds);
  }
};

const clearContextState = async (
  page: import("@playwright/test").Page,
  baseOrigin: string,
): Promise<void> => {
  const context = page.context();
  await context.clearCookies().catch(() => undefined);
  await context.clearPermissions().catch(() => undefined);
  // Clear app-origin storage so a shared context cannot keep stale nr-fc session keys.
  try {
    await budgetedPageGoto(page, baseOrigin, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.evaluate(() => {
      window.localStorage.clear();
      window.sessionStorage.clear();
    });
  } catch {
    // Best-effort: cookies are already cleared; login flow will navigate again.
  }
};

const loginWithCache = async (
  page: import("@playwright/test").Page,
  $testInfo: {
    file: string;
    workerIndex: number;
    annotations: Array<{ type: string; description?: string }>;
  },
  kind: LoginKind,
): Promise<void> => {
  const forceFresh = isLogoutsFeature($testInfo.file);
  const baseOrigin = new URL(baseURL).origin;

  if (forceFresh) {
    await invalidateSsoSession(kind).catch(() => undefined);
    await clearContextState(page, baseOrigin);
  }

  if (!forceFresh) {
    const restored = await tryRestoreSsoSession(page, kind, baseOrigin);
    if (restored) {
      await waitForHeader(page);
      if (await isLoggedIn(page, 30_000)) {
        annotate($testInfo, "sso-session", "using cached SSO session");
        return;
      }
      await invalidateSsoSession(kind);
    }
  }

  await withProviderLock(kind, async () => {
    if (forceFresh) {
      // Another worker/scenario may have left state in the shared context or disk cache.
      await invalidateSsoSession(kind).catch(() => undefined);
      await clearContextState(page, baseOrigin);
    } else {
      const restored = await tryRestoreSsoSession(page, kind, baseOrigin);
      if (restored) {
        await waitForHeader(page);
        if (await isLoggedIn(page, 30_000)) {
          annotate($testInfo, "sso-session", "using cached SSO session (after lock)");
          return;
        }
        await invalidateSsoSession(kind);
      }
    }

    annotate($testInfo, "sso-session", "fresh SSO login");
    await performFreshLogin(page, kind);
    await waitForHeader(page);
    if (!forceFresh) {
      await saveSsoSession(page, kind).catch(() => undefined);
    }
  });
};

Before({ tags: "@loginAsEditor" }, async ({ page, $testInfo }) => {
  // Staff wizard scenarios hit real registries/address/create APIs end-to-end;
  // 240 s was routinely exhausted on deployed latency (bceid already uses 300 s).
  $testInfo.setTimeout(300_000);
  await loginWithCache(page, $testInfo, "editor");
});

Before({ tags: "@loginAsAdmin" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(240_000);
  await loginWithCache(page, $testInfo, "admin");
});

Before({ tags: "@loginAsViewer" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(240_000);
  await loginWithCache(page, $testInfo, "viewer");
});

Before({ tags: "@loginAsBCeID" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(300_000);
  await loginWithCache(page, $testInfo, "bceid");
});

Before({ tags: "@loginAsBCSC" }, async ({ page, $testInfo }) => {
  $testInfo.setTimeout(180_000);
  await loginWithCache(page, $testInfo, "bcsc");
});

const kindFromTags = (tags: string[]): LoginKind | undefined => {
  if (tags.includes("@loginAsEditor")) return "editor";
  if (tags.includes("@loginAsAdmin")) return "admin";
  if (tags.includes("@loginAsViewer")) return "viewer";
  if (tags.includes("@loginAsBCeID")) return "bceid";
  if (tags.includes("@loginAsBCSC")) return "bcsc";
  return undefined;
};

/**
 * Logout hook: preserves a still-valid cached SSO session for reuse by the next
 * scenario in the same worker. If the session is no longer logged in (scenario
 * logged out mid-test, e.g. logouts.feature), invalidate the cache so the next
 * scenario performs a fresh login.
 */
After(
  { tags: "@loginAsEditor or @loginAsAdmin or @loginAsViewer or @loginAsBCeID or @loginAsBCSC" },
  async ({ page, $testInfo, $tags }) => {
    const kind = kindFromTags($tags);
    if (!kind) return;

    if (page.isClosed()) {
      await invalidateSsoSession(kind, $testInfo.workerIndex).catch(() => undefined);
      return;
    }

    const loggedIn = await isLoggedIn(page);
    if (loggedIn) {
      // Preserve the authenticated session for worker-scoped cache reuse.
      // The browser context is discarded by Playwright after this test; the
      // cache file retains cookies/sessionStorage for the next scenario.
      return;
    }

    // The scenario logged out (e.g. login.feature/logouts.feature). Keep the
    // cache unless this is logouts.feature, which must always force fresh login.
    // A stale cache is detected and replaced on next restore.
    if (isLogoutsFeature($testInfo.file)) {
      await invalidateSsoSession(kind, $testInfo.workerIndex).catch(() => undefined);
    }
  },
);
