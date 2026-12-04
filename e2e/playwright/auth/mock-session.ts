import { randomBytes } from "node:crypto";

import type { Page } from "@playwright/test";

import { connectionBudget, shouldBudgetPageLoad } from "../helpers/connection-budget.ts";

export interface MockUserOptions {
  email: string;
  name: string;
  provider: string;
  given_name?: string;
  family_name?: string;
  /** Legacy Cognito-style roles/groups; mapped to cognito:groups for compat. */
  "cognito:groups"?: string[];
  [key: string]: unknown;
}

const ENDED_FLAG = "nr-fc:e2e-session-ended";

// crypto-grade randomness even though this is only a mock id (CodeQL: insecure randomness)
const randomHex = (length: number): string =>
  randomBytes(Math.ceil(length / 2)).toString("hex").slice(0, length);

/**
 * Seeds an oidc-client-ts session in sessionStorage, mirroring the legacy
 * Cypress cy.login() command. Works with the app's normal (non-mock-auth) path
 * because oidc-client-ts reads from WebStorageStateStore.
 */
export const seedMockSession = async (
  page: Page,
  { email, name, provider, ...extra }: MockUserOptions,
): Promise<void> => {
  const userId = randomHex(32);
  const defaultRoles =
    provider === "idir"
      ? ["CLIENT_VIEWER", "CLIENT_EDITOR", "CLIENT_ADMIN", "CLIENT_SUSPEND"]
      : ["USER"];
  const roles =
    (Array.isArray(extra["cognito:groups"]) && extra["cognito:groups"]) || defaultRoles;

  const profile: Record<string, unknown> = {
    "custom:idp_display_name": name,
    "custom:idp_name": provider,
    "custom:idp_user_id": userId,
    "custom:idp_username": userId,
    email,
    given_name: extra.given_name ?? "UAT",
    family_name: extra.family_name ?? "Test",
    "cognito:groups": roles,
    sub: `${provider}\\${userId}`,
    ...extra,
  };

  const authority =
    process.env.VITE_KEYCLOAK_URL ?? "https://dev.loginproxy.gov.bc.ca/auth/realms/standard";
  const clientId =
    process.env.VITE_KEYCLOAK_CLIENT_ID ?? "client-forest-client-management-6732";

  const user = {
    id_token: "mock-id-token",
    session_state: "mock-session-state",
    access_token: "mock-access-token",
    refresh_token: "",
    token_type: "Bearer",
    scope: "openid profile email",
    profile,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };

  const oidcUserKey = `nr-fc:oidc:user:${authority}:${clientId}`;

  await page.addInitScript(
    ({ key, value, ended }) => {
      // Skipped once endMockSession() has marked the session as ended.
      if (window.sessionStorage.getItem(ended)) return;
      window.sessionStorage.setItem(key, JSON.stringify(value));
      window.sessionStorage.setItem("nr-fc:mock-user", JSON.stringify(value));
    },
    { key: oidcUserKey, value: user, ended: ENDED_FLAG },
  );
  // A re-login in an already-open page must clear the ended marker too.
  await page.evaluate((flag) => window.sessionStorage.removeItem(flag), ENDED_FLAG).catch(() => undefined);
};

/**
 * Port of cy.logout(): drops the mock session, expires the idToken cookie and
 * reloads. Init scripts survive reloads, so the ended flag stops re-seeding.
 */
export const endMockSession = async (page: Page): Promise<void> => {
  await page.evaluate((flag) => {
    window.sessionStorage.removeItem("nr-fc:mock-user");
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith("nr-fc:oidc:"))
      .forEach((key) => window.sessionStorage.removeItem(key));
    window.sessionStorage.setItem(flag, "1");
  }, ENDED_FLAG);
  await page.context().clearCookies({ name: "idToken" });
  if (shouldBudgetPageLoad()) await connectionBudget.beforePageLoad();
  await page.reload();
};
