import {
  expect,
  test,
  type ConsoleMessage,
  type Page,
  type Request,
  type Response,
} from "@playwright/test";

import { budgetedPageGoto } from "../helpers/connection-budget.ts";
import { fillSecret } from "./secrets";
import { freshTotp } from "./totp";

/**
 * Real SSO login flows (BC Gov SSO / CSS) against a deployed instance.
 * Shared by the auth smoke specs and the BDD @loginAs* hooks.
 * Credential values are only ever passed through fillSecret() so they never
 * appear in step titles, traces or reports.
 */

const REJECTION = /account or password is incorrect|sign-in was blocked/i;
const MFA_FAILURE =
  /sorry, we're having trouble verifying your account|we couldn't verify your account/i;
const OTC_FIELD = 'input[name="otc"], #idTxtBx_SAOTCC_OTC';
const SSO_URL = /loginproxy|microsoftonline|logon|clp-cgi|siteminder|idtest\.gov\.bc\.ca/i;

const REJECTED_MESSAGE = "Entra rejected the IDIR credentials.";
const NO_TOTP_MESSAGE = "Entra MFA prompt present but E2E_IDIR_TOTP_SECRET is not configured.";
const MFA_FAILED_MESSAGE =
  "Entra could not verify the IDIR account: no verification-code control was offered at the MFA step.";
const MFA_STUCK_MESSAGE =
  "Entra MFA stage not recognised within 30 s: no verification-code field, alternate-method control, rejection or app redirect appeared.";

/** Cool-down before the single whole-sign-in retry. Entra throttle windows
 *  favour spacing over immediate re-attempts; bounded to stay well under the
 *  scenario budget. */
const MFA_RETRY_COOLDOWN_MS = 15_000;

class RetryableMfaError extends Error {
  constructor(message = MFA_FAILED_MESSAGE) {
    super(message);
    this.name = "RetryableMfaError";
  }
}

/** Entra sat on an interstitial page: neither the credential form nor the
 *  app redirect appeared. Same Microsoft-side family as the MFA dead ends,
 *  so it is worth one whole-sign-in retry before failing the scenario. */
class LoginStalledError extends RetryableMfaError {}

export interface LoginCredentials {
  username: string;
  password: string;
  totpSecret?: string;
}

const safeTestInfo = (): ReturnType<typeof test.info> | undefined => {
  try {
    return test.info();
  } catch {
    return undefined;
  }
};

export const reached = async (stage: string, action: () => Promise<void>): Promise<void> => {
  const info = safeTestInfo();
  if (info) {
    info.annotations.push({ type: "auth-stage", description: stage });
    await test.step(stage, action);
    return;
  }
  console.log(`[auth] ${stage}`);
  await action();
};

const warn = (message: string): void => {
  const info = safeTestInfo();
  if (info) {
    info.annotations.push({ type: "warning", description: message });
    return;
  }
  console.warn(`[auth] ${message}`);
};

/**
 * Page-level listeners scoped to one real-SSO login flow: console errors,
 * failed/pending request URLs and the SSO-host responses seen. CI keeps
 * trace/screenshot/video off (public repo - request headers/tokens and typed
 * MFA codes), so a stall must carry its diagnostics in the log itself.
 * Input values are never captured.
 */
const attachLoginFlowEvidence = (page: Page) => {
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const pendingRequests = new Set<string>();
  const ssoResponses: string[] = [];

  const onConsole = (message: ConsoleMessage): void => {
    if (message.type() === "error" && consoleErrors.length < 10) {
      consoleErrors.push(message.text().slice(0, 200));
    }
  };
  const onRequest = (request: Request): void => {
    pendingRequests.add(request.url());
  };
  const onResponse = (response: Response): void => {
    pendingRequests.delete(response.request().url());
    if (ssoResponses.length < 10 && SSO_URL.test(response.url())) {
      ssoResponses.push(`${response.status()} ${response.url()}`);
    }
  };
  const onRequestFailed = (request: Request): void => {
    pendingRequests.delete(request.url());
    if (failedRequests.length < 10) {
      failedRequests.push(`${request.failure()?.errorText ?? "failed"} ${request.url()}`);
    }
  };

  page.on("console", onConsole);
  page.on("request", onRequest);
  page.on("response", onResponse);
  page.on("requestfailed", onRequestFailed);

  return {
    consoleErrors,
    failedRequests,
    pendingRequests,
    ssoResponses,
    detach: (): void => {
      page.off("console", onConsole);
      page.off("request", onRequest);
      page.off("response", onResponse);
      page.off("requestfailed", onRequestFailed);
    },
  };
};

type LoginFlowEvidence = ReturnType<typeof attachLoginFlowEvidence>;

/** Log-only stall evidence (no screenshots in CI; rendered text, never input values). */
const reportLoginStall = async (page: Page, evidence: LoginFlowEvidence): Promise<void> => {
  const loginFmtCount = await page.locator('input[name="loginfmt"]').count().catch(() => -1);
  const title = await page.title().catch(() => "<unavailable>");
  const bodyText = await page
    .evaluate(() => document.body?.innerText.slice(0, 300) ?? "")
    .catch(() => "<unavailable>");
  const pending = [...evidence.pendingRequests].filter((url) => SSO_URL.test(url)).slice(0, 10);
  warn(
    [
      "IDIR stall evidence (log-only; input values are never captured):",
      `  url: ${page.url()}`,
      `  loginfmt inputs in DOM: ${loginFmtCount}`,
      `  title: ${title}`,
      `  body text (first 300 chars): ${JSON.stringify(bodyText)}`,
      `  console errors: ${evidence.consoleErrors.length ? evidence.consoleErrors.join(" | ") : "(none)"}`,
      `  failed requests: ${evidence.failedRequests.length ? evidence.failedRequests.join(" | ") : "(none)"}`,
      `  pending SSO requests: ${pending.length ? pending.join(" | ") : "(none)"}`,
      `  SSO responses seen: ${evidence.ssoResponses.length ? evidence.ssoResponses.join(" | ") : "(none)"}`,
    ].join("\n"),
  );
};

const assertNoEntraError = async (page: Page): Promise<void> => {
  if (await page.getByText(REJECTION).first().isVisible().catch(() => false)) {
    throw new Error(REJECTED_MESSAGE);
  }
  if (await page.getByText(MFA_FAILURE).first().isVisible().catch(() => false)) {
    throw new RetryableMfaError(MFA_FAILED_MESSAGE);
  }
};

const completeTotpChallenge = async (page: Page, secret: string | undefined): Promise<void> => {
  const codeInput = page.locator(OTC_FIELD).first();
  const otherWay = page.locator("#signInAnotherWay").first();
  const useCode = page.getByRole("button", { name: /use a verification code/i }).first();
  const rejection = page.getByText(REJECTION).first();
  const mfaFailure = page.getByText(MFA_FAILURE).first();
  const backToApp = page.waitForURL(
    (url) => !/loginproxy|microsoftonline|logon|login\.microsoftonline/.test(url.href),
    { timeout: 30_000 },
  );

  let stage = await Promise.race([
    rejection.waitFor({ state: "visible", timeout: 30_000 }).then(() => "rejected" as const),
    mfaFailure.waitFor({ state: "visible", timeout: 30_000 }).then(() => "mfa-failed" as const),
    codeInput.waitFor({ state: "visible", timeout: 30_000 }).then(() => "code" as const),
    otherWay.waitFor({ state: "visible", timeout: 30_000 }).then(() => "other" as const),
    useCode.waitFor({ state: "visible", timeout: 30_000 }).then(() => "use-code" as const),
    backToApp.then(() => "done" as const),
  ]).catch(() => "none" as const);
  backToApp.catch(() => undefined);

  if (stage === "rejected") throw new Error(REJECTED_MESSAGE);
  if (stage === "mfa-failed") {
    if (await codeInput.isVisible().catch(() => false)) {
      stage = "code";
    } else if (await useCode.isVisible().catch(() => false)) {
      stage = "use-code";
    } else if (await otherWay.isVisible().catch(() => false)) {
      stage = "other";
    } else {
      throw new RetryableMfaError(MFA_FAILED_MESSAGE);
    }
  }
  if (stage === "done") {
    await reached("IDIR: MFA not required", async () => undefined);
    return;
  }
  if (stage === "none") throw new Error(MFA_STUCK_MESSAGE);
  if (!secret) throw new Error(NO_TOTP_MESSAGE);

  if (stage === "other") {
    await reached("IDIR: OTC picker (sign in another way)", async () => {
      await otherWay.click({ timeout: 30_000 });
      await page.locator('[data-value="PhoneAppOTP"]').first().click({ timeout: 30_000 });
      const visible = await codeInput
        .waitFor({ state: "visible", timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      if (!visible) throw new RetryableMfaError(MFA_FAILED_MESSAGE);
    });
  } else if (stage === "use-code") {
    await reached("IDIR: OTC picker (verification code)", async () => {
      await useCode.click({ timeout: 30_000 });
      const visible = await codeInput
        .waitFor({ state: "visible", timeout: 30_000 })
        .then(() => true)
        .catch(() => false);
      if (!visible) throw new RetryableMfaError(MFA_FAILED_MESSAGE);
    });
  }

  await reached("IDIR: OTC submitted", async () => {
    await fillSecret(codeInput, await freshTotp(secret));
    await page
      .locator('#idSubmit_SAOTCC_Continue, input[type="submit"], button[type="submit"]')
      .first()
      .click({ timeout: 30_000 });
  });
};

const finishPostMfaPrompts = async (
  page: Page,
  user: string,
  isAppUrl: (pathname: string) => boolean,
): Promise<void> => {
  const localPart = user.split("\\").pop()!.split("@")[0];
  const escaped = localPart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pickAccount = page.getByRole("heading", { name: /pick an account/i });
  const accountTile = page.getByText(new RegExp(`^${escaped}`, "i")).first();
  const staySignedIn = page.locator('input#idBtn_Back, input[value="No"]').first();

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const remaining = Math.max(1_000, deadline - Date.now());
    // Web-first: race the next real signal instead of polling visibility on a
    // 500 ms tick (EGM F-02).
    const raced = await Promise.race([
      page.waitForURL((url) => isAppUrl(new URL(url).pathname), { timeout: remaining }).then(() => "app" as const),
      pickAccount.waitFor({ state: "visible", timeout: remaining }).then(() => "pick" as const),
      staySignedIn.waitFor({ state: "visible", timeout: remaining }).then(() => "stay" as const),
      page
        .waitForURL((url) => {
          const p = new URL(url).pathname;
          return p === "/error" || p.includes("unauthorized");
        }, { timeout: remaining })
        .then(() => "error" as const),
    ]).catch(() => "stalled" as const);
    if (raced === "app") return;
    if (raced === "error") {
      throw new Error(`App redirected to ${new URL(page.url()).pathname} after IDIR login`);
    }
    if (raced === "stalled") break;
    await assertNoEntraError(page);
    if (raced === "pick") await accountTile.click();
    else await staySignedIn.click();
  }
  await assertNoEntraError(page);
  if (isAppUrl(new URL(page.url()).pathname)) return;
  throw new Error(
    `Entra post-MFA prompts did not resolve within 60 s (last page: ${new URL(page.url()).pathname}).`,
  );
};

/** Falls back to the Keycloak chooser link when kc_idp_hint was not honoured. */
const chooseFromKeycloakChooser = async (page: Page, linkName: RegExp, label: string) => {
  const chooser = page.getByRole("heading", { name: /Authenticate with:/i });
  if (await chooser.isVisible().catch(() => false)) {
    warn(`${label} hit Keycloak chooser - kc_idp_hint may be missing/wrong; using fallback link click.`);
    await reached(`${label}: Keycloak chooser`, async () => {
      await page.getByRole("link", { name: linkName }).click();
      await page.waitForURL(SSO_URL, { timeout: 60_000 });
    });
  }
};

const STAFF_APP_PATH = /\/(search|dashboard|clients|submissions)/;

/** IDIR (Entra + TOTP) login starting from the landing page. */
export const loginIdir = async (
  page: Page,
  { username, password, totpSecret }: LoginCredentials,
  landing = "/",
): Promise<void> => {
  // Page-level stall diagnostics, scoped to this login flow only (detached at
  // both exits below; page teardown covers anything they miss).
  const loginFlowEvidence = attachLoginFlowEvidence(page);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await reached("landing page", async () => {
        await budgetedPageGoto(page, landing, { timeout: 30_000 });
        await expect(page.getByRole("button", { name: "Log in with IDIR" })).toBeVisible({
          timeout: 30_000,
        });
      });

      await reached("IDIR: start login", async () => {
        await page.getByRole("button", { name: "Log in with IDIR" }).click();
        // A live Keycloak/Entra session in the context silently re-authenticates
        // straight back to the app; the IdP forms never appear (waiting for them
        // would hang until timeout). Race the app redirect against the SSO hop.
        await Promise.race([
          page.waitForURL(SSO_URL, { timeout: 60_000 }).then(() => "sso" as const).catch(() => undefined),
          page
            .waitForURL((url) => STAFF_APP_PATH.test(url.pathname), { timeout: 60_000 })
            .then(() => "app" as const)
            .catch(() => undefined),
        ]);
      });

      if (STAFF_APP_PATH.test(new URL(page.url()).pathname)) {
        warn("IDIR: silent IdP re-auth (valid Entra/Keycloak cookies) - skipped credential entry.");
      } else {
        await chooseFromKeycloakChooser(page, /IDIR/i, "IDIR");

        // Entra may also complete silently AFTER matching the SSO host (live Entra
        // session resolves on an intermediate page). Race the credential form
        // against the app bounce instead of assuming the form will render.
        const loginForm = page.locator('input[name="loginfmt"], input[type="email"]').first();
        const entry = await Promise.race([
          loginForm.waitFor({ state: "visible", timeout: 60_000 }).then(() => "form" as const).catch(() => "none" as const),
          page
            .waitForURL((url) => STAFF_APP_PATH.test(url.pathname), { timeout: 60_000 })
            .then(() => "app" as const)
            .catch(() => "none" as const),
        ]);

        if (entry === "app") {
          warn("IDIR: Entra completed silently after the SSO hop - skipped credential entry.");
        } else if (entry === "none") {
          await reportLoginStall(page, loginFlowEvidence);
          throw new LoginStalledError(
            `IDIR sign-in stalled: neither the Entra credential form nor the app redirect appeared (last url: ${page.url()}).`,
          );
        } else {
          await reached("IDIR: loginfmt submitted", async () => {
            await fillSecret(loginForm, username);
            await page.locator('input[type="submit"], button[type="submit"]').first().click({
              timeout: 30_000,
            });
            await assertNoEntraError(page);
          });

          await reached("IDIR: passwd submitted", async () => {
            await fillSecret(
              page.locator('input[name="passwd"], input[type="password"]').first(),
              password,
            );
            await page.locator('input[type="submit"], button[type="submit"]').first().click({
              timeout: 30_000,
            });
          });

          await completeTotpChallenge(page, totpSecret);
          await reached("IDIR: post-MFA prompts", async () => {
            await finishPostMfaPrompts(page, username, (p) => STAFF_APP_PATH.test(p));
          });
        }
      }

      await reached("app redirect / logged in", async () => {
        await page.waitForURL((url) => STAFF_APP_PATH.test(url.pathname), { timeout: 60_000 });
        await expect(logoutControl(page).first()).toBeVisible({ timeout: 30_000 });
      });
      loginFlowEvidence.detach();
      return;
    } catch (error) {
      if (error instanceof RetryableMfaError && attempt === 0) {
        warn(
          "IDIR sign-in hit a retryable Entra dead end (MFA or stalled interstitial); retrying whole sign-in once from landing.",
        );
        // Entra throttle windows favour spacing over immediate re-attempts:
        // one bounded cool-down before the single internal retry (attempt 0).
        await new Promise<void>((resolve) => setTimeout(resolve, MFA_RETRY_COOLDOWN_MS));
        continue;
      }
      loginFlowEvidence.detach();
      throw error;
    }
  }
};

const EXTERNAL_APP_PATH = /\/(new-client-bcsc|new-client|dashboard|search|clients)/;

/** Business BCeID (SiteMinder) login using the ?ref=external auto-login. */
export const loginBceid = async (
  page: Page,
  { username, password }: LoginCredentials,
): Promise<void> => {
  const onApp = () => EXTERNAL_APP_PATH.test(new URL(page.url()).pathname);

  await reached("landing page (ref=external auto-login)", async () => {
    await budgetedPageGoto(page, "/landing?ref=external", { timeout: 30_000 });
  });

  // Shared contexts may carry stale SSO/SiteMinder cookies. Race app redirect vs SSO page.
  const initialState = await Promise.race([
    page.waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: 60_000 }).then(() => "app" as const),
    page.waitForURL(SSO_URL, { timeout: 60_000 }).then(() => "sso" as const),
  ]).catch(() => "unknown" as const);
  if (initialState === "unknown") {
    if (onApp()) {
      // fall through to final assertion
    } else {
      throw new Error(`BCeID login did not reach SSO or app (url: ${page.url()})`);
    }
  }

  if (!onApp()) {
    await chooseFromKeycloakChooser(page, /Business BCeID/i, "BCeID");

    // SMSESSION/cached SiteMinder state can show a different page (already logged in,
    // chooser/error) or auto-redirect to app without exposing #user.
    const siteMinderState = await Promise.race([
      page.locator("#user").first().waitFor({ state: "visible", timeout: 30_000 }).then(() => "form" as const),
      page.waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: 30_000 }).then(() => "app" as const),
    ]).catch(() => "unknown" as const);

    if (siteMinderState === "form") {
      await reached("BCeID: SiteMinder logon", async () => {
        await expect(page.getByText(/SiteMinder|Log in/i).first()).toBeVisible({ timeout: 30_000 });
      });

      await reached("BCeID: credentials submitted", async () => {
        await fillSecret(page.locator("#user").first(), username);
        await fillSecret(page.locator("#password").first(), password);
        await page.locator('input[type="submit"], button[type="submit"]').first().click({ timeout: 30_000 });
      });
    } else if (siteMinderState === "unknown" && !onApp()) {
      // Last resort: if a continue/submit button is present on SSO page, click it.
      const continueBtn = page.locator('input[type="submit"], button[type="submit"]').first();
      if (SSO_URL.test(page.url()) && (await continueBtn.isVisible().catch(() => false))) {
        warn("BCeID: SiteMinder #user not visible; clicking continue on current SSO page.");
        await continueBtn.click({ timeout: 30_000 }).catch(() => undefined);
      } else if (!onApp()) {
        throw new Error(`BCeID SiteMinder logon form not visible and app not reached (url: ${page.url()})`);
      }
    }
  }

  await reached("app redirect / logged in", async () => {
    await page.waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: 60_000 });
    await expect(logoutControl(page).first()).toBeVisible({ timeout: 30_000 });
  });
};

/** BC Services Card (idtest, username/password test login) using ?ref=individual. */
export const loginBcsc = async (
  page: Page,
  { username, password }: LoginCredentials,
): Promise<void> => {
  const onApp = () => EXTERNAL_APP_PATH.test(new URL(page.url()).pathname);

  await reached("landing page (ref=individual auto-login)", async () => {
    await budgetedPageGoto(page, "/landing?ref=individual", { timeout: 30_000 });
    // Silent re-auth (live Keycloak/idtest cookies) can bounce straight back to
    // the app without rendering the idtest form; race it against the SSO hop.
    await Promise.race([
      page.waitForURL(SSO_URL, { timeout: 60_000 }).then(() => "sso" as const).catch(() => undefined),
      page
        .waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: 60_000 })
        .then(() => "app" as const)
        .catch(() => undefined),
    ]);
  });

  if (onApp()) {
    warn("BCSC: silent IdP re-auth (valid Keycloak/idtest cookies) - skipped credential entry.");
  } else {
    await chooseFromKeycloakChooser(page, /BC Services Card/i, "BCSC");

    await reached("BCSC: idtest entry page", async () => {
      await Promise.race([
        page
          .waitForURL(/idtest\.gov\.bc\.ca/i, { timeout: 60_000 })
          .then(() => "idtest" as const)
          .catch(() => undefined),
        page
          .waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: 60_000 })
          .then(() => "app" as const)
          .catch(() => undefined),
      ]);
      if (!onApp()) {
        await expect(page.getByRole("heading", { level: 1, name: /Log in to/i }).first()).toBeVisible({
          timeout: 30_000,
        });
      }
    });

    if (!onApp()) {
      const testLoginBtn = page.getByRole("button", { name: /Test with username and password/i });
      if (await testLoginBtn.isVisible().catch(() => false)) {
        await reached("BCSC: select test username/password login", async () => {
          await testLoginBtn.click();
        });
      }

      await reached("BCSC: credentials submitted", async () => {
        const userField = page.getByRole("textbox", { name: /Email or username/i }).first();
        const passwordField = page.getByRole("textbox", { name: /Password/i }).first();
        await expect(userField).toBeVisible({ timeout: 30_000 });
        await fillSecret(userField, username);
        await fillSecret(passwordField, password);
        await page.getByRole("button", { name: "Continue" }).click({ timeout: 30_000 });
      });
    }
  }

  await reached("app redirect / logged in", async () => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const remaining = Math.max(1_000, deadline - Date.now());
      // Web-first race over the possible idtest hops (EGM F-02): app arrival,
      // terms checkbox, continue button, or an error bounce - whichever signal
      // appears next, instead of a 1 s tick poll.
      const raced = await Promise.race([
        page
          .waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: remaining })
          .then(() => "app" as const),
        page
          .getByRole("checkbox", { name: /I agree.*Terms of Use/i })
          .first()
          .waitFor({ state: "visible", timeout: remaining })
          .then(() => "terms" as const),
        page
          .getByRole("button", { name: "Continue" })
          .first()
          .waitFor({ state: "visible", timeout: remaining })
          .then(() => "continue" as const),
        page
          .waitForURL((url) => url.pathname === "/error" || url.pathname.includes("unauthorized"), {
            timeout: remaining,
          })
          .then(() => "error" as const),
      ]).catch(() => "stalled" as const);

      if (raced === "app") break;
      if (raced === "error") {
        throw new Error(`App redirected to ${new URL(page.url()).pathname} after BCSC login`);
      }
      if (raced === "terms") {
        await page
          .getByRole("checkbox", { name: /I agree.*Terms of Use/i })
          .first()
          .check({ timeout: 10_000 })
          .catch(() => undefined);
        continue;
      }
      if (raced === "continue") {
        await reached("BCSC: idtest continue", async () => {
          await page
            .getByRole("button", { name: "Continue" })
            .first()
            .click({ timeout: 30_000 })
            .catch(() => undefined);
        });
        continue;
      }
      break; // stalled
    }
    await page.waitForURL((url) => EXTERNAL_APP_PATH.test(url.pathname), { timeout: 30_000 });
    await expect(logoutControl(page).first()).toBeVisible({ timeout: 30_000 });
  });
};

/** Both staff (side-nav link) and external (header button) logout controls. */
export function logoutControl(page: Page) {
  return page
    .locator("[data-id='logout-btn']")
    .or(page.getByRole("link", { name: "Logout", exact: true }));
}

export const isLoggedIn = async (page: Page, timeout = 0): Promise<boolean> =>
  logoutControl(page)
    .first()
    .isVisible({ timeout })
    .catch(() => false);

/**
 * App logout through the UI (logout button, then the confirmation modal when one
 * appears). Handles both header layouts. The final provider-specific leg (D-010)
 * is left to the app.
 */
export const logOut = async (page: Page): Promise<void> => {
  const control = logoutControl(page).first();
  // Real interaction, bounded and reachable: scroll first (the side-nav logout
  // sits at the viewport edge), visible+enabled wait, click; if actionability
  // is blocked by a transient overlay, keyboard-activate the focused control -
  // still what a keyboard user does, never force. (A bare evaluate-el.click()
  // was the Cypress force-click-ism, EGM V-05, but the plain real click hit a
  // 20 s actionability stall on deployed CI - hence the explicit ladder.)
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible({ timeout: 10_000 });
  try {
    await control.click({ timeout: 10_000 });
  } catch {
    await control.focus();
    await page.keyboard.press("Enter");
  }
  // CSS chain first (proven against the deployed app), role-based second.
  const confirm = page
    .locator("cds-modal[open] cds-modal-footer-button", { hasText: "Logout" })
    .or(page.getByRole("dialog").getByRole("button", { name: "Logout", exact: true }))
    .first();
  if (await confirm.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await confirm.click({ timeout: 30_000 });
  }
  // The app leaves the authenticated area: the logout control must disappear.
  await expect(logoutControl(page)).toHaveCount(0, { timeout: 30_000 });
};
