import {
  Log,
  User,
  UserManager,
  WebStorageStateStore,
  type UserManagerSettings,
} from "oidc-client-ts";
import { oidcConfig, mockAuthEnabled } from "@/CoreConstants";

/**
 * BC Gov SSO (Keycloak standard realm) OIDC integration.
 *
 * This module owns the oidc-client-ts UserManager and keeps OIDC protocol
 * details out of the app-facing session adapter.
 *
 * TODO(S3b): confirm kc_idp_hint values per environment/provider (BCSC parity).
 * TODO(S3b): confirm whether access_token or id_token is the API bearer token.
 */
export const OIDC_STORAGE_KEY_PREFIX = "nr-fc:oidc:";

/**
 * Mock auth support (VITE_MOCK_AUTH=true).
 *
 * Stores a predictable User in sessionStorage so the app can run without a real
 * IdP (Playwright/local fast tests). The mock user is shaped like an oidc-client-ts
 * User and is picked up by getOidcUser()/ForestClientUserSession.loadUser().
 *
 * To override the default mock user before login, set sessionStorage key
 * nr-fc:mock-user-overrides to a JSON object with optional fields: provider,
 * displayName, userId, businessId, email, firstName, lastName, businessName,
 * roles, birthdate, address. The stored mock user itself is kept at
 * nr-fc:mock-user.
 */
export const MOCK_USER_STORAGE_KEY = "nr-fc:mock-user";
export const MOCK_USER_OVERRIDES_KEY = "nr-fc:mock-user-overrides";

export interface MockUserOverrides {
  provider?: string;
  displayName?: string;
  userId?: string;
  businessId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  businessName?: string;
  roles?: string[];
  birthdate?: string;
  address?: Record<string, unknown>;
}

const defaultMockByProvider = (
  provider: string,
): Record<string, unknown> => {
  const normalized = provider.toLowerCase();
  if (normalized === "bceidbusiness") {
    return {
      "custom:idp_display_name": "Uat Test",
      "custom:idp_name": "bceidbusiness",
      "custom:idp_user_id": "uattest",
      "custom:idp_username": "uattest",
      "custom:idp_business_id": "automationinc",
      "custom:idp_business_name": "Automation Inc",
      email: "uattest@gov.bc.ca",
      given_name: "",
      family_name: "",
      "cognito:groups": ["USER"],
    };
  }
  if (normalized === "bcsc") {
    return {
      "custom:idp_display_name": "James Baxter",
      "custom:idp_name": "ca.bc.gov.flnr.fam.dev",
      "custom:idp_user_id": "bcsc-test-user",
      "custom:idp_username": "bcsc-test-user",
      email: "jbaxter@gov.bc.ca",
      given_name: "James",
      family_name: "Baxter",
      birthdate: "1986-11-12",
      address: {
        formatted: JSON.stringify({
          street_address: "4000 SEYMOUR PLACE",
          country: "CA",
          locality: "VICTORIA",
          region: "BC",
          postal_code: "V8Z 1C8",
        }),
      },
      "cognito:groups": [],
    };
  }
  // Default: idir
  return {
    "custom:idp_display_name": "Doe, John",
    "custom:idp_name": "idir",
    "custom:idp_user_id": "jdoe-id",
    "custom:idp_username": "JDOE",
    "custom:idp_business_id": "",
    email: "john.doe@gov.bc.ca",
    given_name: "John",
    family_name: "Doe",
    "cognito:groups": ["CLIENT_EDITOR"],
  };
};

const readMockOverrides = (): MockUserOverrides => {
  if (typeof window === "undefined") return {};
  const raw = window.sessionStorage.getItem(MOCK_USER_OVERRIDES_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch {
    return {};
  }
};

export const buildMockUser = (
  provider: string,
  overrides: MockUserOverrides = {},
): User => {
  const base = defaultMockByProvider(provider);
  const profile: Record<string, unknown> = {
    ...base,
    sub: `${provider}\\${String(base["custom:idp_user_id"] ?? "mock-user")}`,
  };

  if (overrides.displayName) profile["custom:idp_display_name"] = overrides.displayName;
  if (overrides.userId) {
    profile["custom:idp_user_id"] = overrides.userId;
    profile["custom:idp_username"] = overrides.userId;
    profile.sub = `${provider}\\${overrides.userId}`;
  }
  if (overrides.businessId) profile["custom:idp_business_id"] = overrides.businessId;
  if (overrides.email) profile.email = overrides.email;
  if (overrides.firstName) profile.given_name = overrides.firstName;
  if (overrides.lastName) profile.family_name = overrides.lastName;
  if (overrides.businessName) profile["custom:idp_business_name"] = overrides.businessName;
  if (overrides.roles) profile["cognito:groups"] = overrides.roles;
  if (overrides.birthdate) profile.birthdate = overrides.birthdate;
  if (overrides.address) profile.address = overrides.address;

  return new User({
    access_token: "mock-access-token",
    id_token: "mock-id-token",
    token_type: "Bearer",
    session_state: "mock-session-state",
    profile: profile as User["profile"],
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    scope: oidcConfig.scope,
  });
};

export const seedMockUser = (
  provider: string,
  overrides: MockUserOverrides = {},
): User => {
  const user = buildMockUser(provider, overrides);
  if (typeof window !== "undefined") {
    window.sessionStorage.setItem(MOCK_USER_STORAGE_KEY, user.toStorageString());
  }
  return user;
};

export const clearMockUser = (): void => {
  if (typeof window !== "undefined") {
    window.sessionStorage.removeItem(MOCK_USER_STORAGE_KEY);
  }
};

export const getMockOidcUser = (): User | null => {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(MOCK_USER_STORAGE_KEY);
  if (!raw) return null;
  try {
    return User.fromStorageString(raw);
  } catch {
    return null;
  }
};

export const createOidcSettings = (): UserManagerSettings => ({
  authority: oidcConfig.authority,
  client_id: oidcConfig.client_id,
  redirect_uri: oidcConfig.redirect_uri,
  post_logout_redirect_uri: oidcConfig.post_logout_redirect_uri,
  response_type: oidcConfig.response_type,
  scope: oidcConfig.scope,
  // Public client + PKCE S256. oidc-client-ts uses PKCE by default for code flow.
  automaticSilentRenew: false,
  loadUserInfo: false,
  userStore:
    typeof window !== "undefined"
      ? new WebStorageStateStore({
          store: window.sessionStorage,
          prefix: OIDC_STORAGE_KEY_PREFIX,
        })
      : undefined,
});

let userManager: UserManager | undefined;

export const getUserManager = (): UserManager => {
  if (!userManager) {
    userManager = new UserManager(createOidcSettings());
  }
  return userManager;
};

// Test seam: allows unit tests to inject/reset the singleton.
export const setUserManager = (manager: UserManager | undefined): void => {
  userManager = manager;
};

export const getOidcUser = async (): Promise<User | null> => {
  if (mockAuthEnabled) {
    return getMockOidcUser();
  }
  return getUserManager().getUser();
};

export const isRedirectCallback = (location: Location = window.location): boolean => {
  const params = new URLSearchParams(location.search);
  return params.has("code") && params.has("state");
};

/**
 * Removes OIDC callback params from the URL while preserving any other query
 * params (e.g. fd_to) and hash.
 */
export const cleanCallbackParams = (location: Location = window.location): void => {
  const url = new URL(location.href);
  if (!url.searchParams.has("code") && !url.searchParams.has("state")) {
    return;
  }
  url.searchParams.delete("code");
  url.searchParams.delete("state");
  const cleaned = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, document.title, cleaned);
};

/**
 * Map app provider keys to BC Gov SSO kc_idp_hint values.
 * Defensive mapping: unknown providers are passed through lower-cased.
 *
 * - IDIR uses the CSS standard-realm broker alias `azureidir` (not `idir`).
 * - BCeID Business uses `bceidbusiness`.
 * - BC Services Card uses this integration's CSS client ID, not `bcsc`
 *   (BC Gov SSO docs "Do Skip the Keycloak Default Login Page").
 */
export const resolveIdpHint = (provider: string): string => {
  const normalized = provider.toLowerCase();
  const hints: Record<string, string> = {
    idir: "azureidir",
    bceidbusiness: "bceidbusiness",
    bcsc: oidcConfig.client_id,
  };
  return hints[normalized] ?? normalized;
};

export const signIn = async (provider: string): Promise<void> => {
  if (mockAuthEnabled) {
    const overrides = readMockOverrides();
    seedMockUser(provider, overrides);
    window.location.assign("/authCallback");
    return;
  }
  await getUserManager().signinRedirect({
    extraQueryParams: {
      kc_idp_hint: resolveIdpHint(provider),
    },
  });
};

export const handleSigninCallback = async (
  url?: string,
): Promise<User | undefined> => {
  const mgr = getUserManager();
  return mgr.signinRedirectCallback(url);
};

export const signOut = async (): Promise<void> => {
  if (mockAuthEnabled) {
    clearMockUser();
    return;
  }
  const mgr = getUserManager();
  // Remove local OIDC user state first; final logout leg is handled by
  // LogoutPage (D-010, VITE_LOGOUT_${provider}_URL redirect).
  await mgr.removeUser();
};

export const getAccessToken = (user: User | null | undefined): string | undefined => {
  return user?.access_token ?? undefined;
};

export const getIdToken = (user: User | null | undefined): string | undefined => {
  return user?.id_token ?? undefined;
};

export const getUserProfile = (
  user: User | null | undefined,
): Record<string, unknown> => {
  return (user?.profile ?? {}) as Record<string, unknown>;
};

// Keep oidc-client-ts logging quiet by default; enable in debug sessions.
Log.setLogger(console);
Log.setLevel(Log.NONE);
