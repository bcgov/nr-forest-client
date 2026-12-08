# E2E (Playwright + playwright-bdd)

Gherkin features live in `features/`, step definitions in `steps/`. `bddgen`
generates the specs; run with:

```sh
BASE_URL=http://localhost:3000 npx bddgen && BASE_URL=http://localhost:3000 npx playwright test --project=bdd
```

## Which scenarios run where

`playwright.config.ts` excludes scenarios with `grepInvert` (skipped, never failed):

| Tag | Excluded when | Why |
| --- | --- | --- |
| `@sso` | `BASE_URL` is `localhost` / `127.0.0.1` | Drives the real Keycloak / BC Services Card page. |
| `@loginAsEditor`, `@loginAsAdmin`, `@loginAsViewer` | local `BASE_URL`, or the kind's username/password are unset | Real IDIR SSO login with MFA; credentials come from env, never from feature files. |
| `@loginAsBCeID`, `@loginAsBCSC` | same as above | Real BCeID / BCSC SSO login. |

Credentials are read by `playwright/env.ts` (`E2E_IDIR_USERNAME`,
`E2E_IDIR_PASSWORD`, `E2E_IDIR_TOTP_SECRET`, `E2E_BCEID_*`, `E2E_BCSC_*`,
`E2E_ADMIN_*`, `E2E_VIEWER_*`). Put them in a local, git-ignored `.env`.

Everything else runs against a local dev server with the mock session
(`playwright/auth/mock-session.ts`) and stubbed `/api/**` calls
(`playwright/helpers/api-mocks.ts`).

## Feature flags

`setFeatureFlags` (`playwright/helpers/cypress-compat.ts`) sets the
`VITE_FEATURE_FLAGS` localStorage key before load. The app reads that key before
the build env, so the same step works on the dev server and on deployed builds.
Scenarios that assume flags off pin them explicitly (see `landing.feature`), because
the dev `.env` turns on the BCeID and BCSC buttons.

## Deployed route rate limiting

The Silver OpenShift route limits each client IP to 75 new TCP connections and
150 HTTP requests per 3 seconds. A fresh browser context loading the app uses
~40+ connections, so concurrent fresh contexts from the same runner IP can cause
`net::ERR_CONNECTION_REFUSED` / `ERR_EMPTY_RESPONSE` against a healthy pod.

Mitigations in this suite:

- `workers: 2` and `fullyParallel: false` when `BASE_URL` is non-local (deployed).
  Local mocked runs keep Playwright defaults for speed.
- `playwright/helpers/connection-budget.ts` enforces a minimum gap before page
  loads / fresh contexts on deployed targets. Default 5500 ms (2 workers ×
  ~40-conn bursts ≈ 44 new TCP connections / 3 s, under the router's 75/3 s
  limit); override with `PW_MIN_LOAD_INTERVAL_MS` (set `0` only on routes with
  raised limits). Direct `route.fetch()` calls take a shorter gap from the same
  budget.
- `globalSetup` pre-generates SSO session cache files once per configured
  provider (IDIR/BCeID/BCSC), sequentially, so scenarios restore sessions instead
  of doing repeated real IdP logins. Fallback fresh logins are serialized by a
  file lock and the TOTP window guard avoids Entra OTP replay.
- On deployed runs, browser contexts are reused per worker/kind to avoid repeated
  context-creation connection bursts; pages are still isolated per scenario.

## Local mocked lane — exact boot recipe (verified 2026-12-05)

The mocked lane needs env in BOTH processes; drift fails silently with
logged-out boots (EGM finding V-03 reproduced twice in one night).

1. `frontend/.env` (gitignored) consumed by the vite dev server:
   ```
   VITE_NODE_ENV=test
   VITE_BACKEND_URL=http://localhost:8080
   VITE_FRONTEND_URL=http://localhost:3000
   VITE_PORT=3000
   VITE_ZONE=TEST
   VITE_MOCK_AUTH=true
   VITE_KEYCLOAK_URL=https://test.loginproxy.gov.bc.ca/auth/realms/standard
   VITE_KEYCLOAK_CLIENT_ID=client-forest-client-management-6732
   VITE_LOGOUT_BCSC_URL=http://localhost:3000
   VITE_LOGOUT_BCEIDBUSINESS_URL=http://localhost:3000
   VITE_LOGOUT_IDIR_URL=http://localhost:3000
   ```
2. `cd frontend && npm ci && npm run start`
3. e2e process must see the SAME Keycloak pair (mock-session derives its
   storage keys from them):
   ```
   cd e2e
   env -u CI BASE_URL=http://localhost:3000 \
     VITE_KEYCLOAK_URL=https://test.loginproxy.gov.bc.ca/auth/realms/standard \
     VITE_KEYCLOAK_CLIENT_ID=client-forest-client-management-6732 \
     npx playwright test
   ```
Expected on green: **82 passed, 2 failed** — the 2 are `landing.feature`
"Try to log with BCeID/IDIR", whose "button still visible after click"
expectation is a Cypress-era artifact (intercepted navigations). Post-mock
sign-in navigates to `/search` (probe-verified); fixing needs a feature-text
edit (owner decision, features are sacred).
