import { version } from "../package.json";

export const checkEnv = (key: string) =>
  window.localStorage.getItem(key) || import.meta.env[key];

export const featureFlags: Record<string, any> = JSON.parse(
  checkEnv("VITE_FEATURE_FLAGS") || "{}"
);
export const backendUrl: string = checkEnv("VITE_BACKEND_URL");
export const frontendUrl: string = checkEnv("VITE_FRONTEND_URL");
export const greenDomain: string = checkEnv("VITE_GREEN_DOMAIN");
export const nodeEnv: string = checkEnv("VITE_NODE_ENV");

export const appVersion: string = version;

// BC Gov SSO / Keycloak (standard realm, public PKCE S256).
// VITE_KEYCLOAK_URL is the realm issuer/authority URL, e.g.
// https://dev.loginproxy.gov.bc.ca/auth/realms/standard
export const keycloakAuthority: string = checkEnv("VITE_KEYCLOAK_URL");
export const keycloakClientId: string = checkEnv("VITE_KEYCLOAK_CLIENT_ID");
export const zone: string = checkEnv("VITE_ZONE");
export const mockAuthEnabled: boolean =
  `${checkEnv("VITE_MOCK_AUTH")}`.toLowerCase() === "true";

export const oidcConfig = {
  authority: keycloakAuthority,
  client_id: keycloakClientId,
  redirect_uri: `${frontendUrl}/dashboard`,
  post_logout_redirect_uri: `${frontendUrl}/logout`,
  scope: "openid profile email",
  response_type: "code" as const,
};

// Backward-compatible aliases while migration completes (remove in S3b/S9).
// TODO(S3b): remove Cognito-named exports after all consumers migrate.
export const cognitoEnvironment: string = zone;
export const cognitoClientId: string = keycloakClientId;
