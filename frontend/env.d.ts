/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_URL: string;
  readonly VITE_FRONTEND_URL: string;
  readonly VITE_NODE_ENV: string;
  readonly VITE_GREEN_DOMAIN: string;
  readonly VITE_ZONE: string;
  readonly VITE_FEATURE_FLAGS: string;
  readonly VITE_KEYCLOAK_URL: string;
  readonly VITE_KEYCLOAK_CLIENT_ID: string;
  readonly VITE_MOCK_AUTH: string;
  readonly [key: `VITE_LOGOUT_${string}_URL`]: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
