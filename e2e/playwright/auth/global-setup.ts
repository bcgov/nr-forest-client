import { chromium, type FullConfig } from "@playwright/test";

import { connectionBudget, isLocalBaseUrl, shouldBudgetPageLoad } from "../helpers/connection-budget.ts";
import { baseURL, credentials } from "../env.ts";
import { loginBcsc, loginBceid, loginIdir, type LoginCredentials } from "./login.ts";
import { readSsoSession, saveSsoSession, withProviderLock } from "./session-cache.ts";

type LoginKind = "editor" | "admin" | "viewer" | "bceid" | "bcsc";

const allKinds: LoginKind[] = ["editor", "admin", "viewer", "bceid", "bcsc"];

const hasCreds = (kind: LoginKind): boolean => {
  const c = credentials()[kind] as LoginCredentials;
  return Boolean(c.username && c.password);
};

const loginKind = async (page: import("@playwright/test").Page, kind: LoginKind): Promise<void> => {
  const creds = credentials()[kind] as LoginCredentials;
  if (kind === "editor" || kind === "admin" || kind === "viewer") {
    await loginIdir(page, creds);
  } else if (kind === "bceid") {
    await loginBceid(page, creds);
  } else {
    await loginBcsc(page, creds);
  }
};

export default async function globalSetup(_config: FullConfig): Promise<void> {
  if (isLocalBaseUrl) return;

  const configured = allKinds.filter(hasCreds);
  if (configured.length === 0) {
    console.log("[globalSetup] No SSO credentials configured; skipping SSO pre-login.");
    return;
  }

  const browser = await chromium.launch();
  try {
    for (const kind of configured) {
      // Same provider lock the in-test self-heal path uses: a prewarm must not
      // race a worker that is mid-login for the same account (shared .auth).
      await withProviderLock(kind, async () => {
      const cached = await readSsoSession(kind);
      if (cached) {
        console.log(`[globalSetup] Reusing valid cached SSO session for ${kind}`);
        return;
      }

      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
        const page = await context.newPage();
        try {
          if (shouldBudgetPageLoad()) await connectionBudget.beforeNewContext();
          console.log(`[globalSetup] Logging in ${kind} (attempt ${attempt + 1}/2)`);
          await loginKind(page, kind);
          await saveSsoSession(page, kind);
          console.log(`[globalSetup] Saved SSO session for ${kind}`);
          lastError = undefined;
          await context.close().catch(() => undefined);
          break;
        } catch (error) {
          lastError = error;
          console.warn(`[globalSetup] Failed ${kind} login attempt ${attempt + 1}/2: ${String(error)}`);
          await context.close().catch(() => undefined);
          if (attempt === 0) {
            if (shouldBudgetPageLoad()) await connectionBudget.beforePageLoad();
          }
        }
      }
      if (lastError) {
        console.warn(`[globalSetup] Skipping ${kind} pre-login after failure; scenarios will self-heal/fail individually.`);
      }
      });
    }
  } finally {
    await browser.close();
  }
}
