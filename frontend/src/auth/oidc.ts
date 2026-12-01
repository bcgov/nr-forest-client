import {
  Log,
  UserManager,
  WebStorageStateStore,
  type User,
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
 * TODO(S3b): verify BCSC hint for this client (bcsc vs other alias).
 */
export const resolveIdpHint = (provider: string): string => {
  const normalized = provider.toLowerCase();
  const hints: Record<string, string> = {
    idir: "idir",
    bceidbusiness: "bceidbusiness",
    bcsc: "bcsc",
  };
  return hints[normalized] ?? normalized;
};

export const signIn = async (provider: string): Promise<void> => {
  if (mockAuthEnabled) {
    // Mock auth is handled by the session adapter / test harness.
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
