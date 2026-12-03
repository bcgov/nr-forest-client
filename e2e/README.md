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
