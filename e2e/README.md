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

There are no mocks or stubs in this suite: every scenario drives the original
app against the deployed instance (or a dev server you start yourself).

## Deployed route rate limiting

The Silver OpenShift route limits each client IP to 75 new TCP connections and
150 HTTP requests per 3 seconds. A fresh browser context loading the app uses
~40+ connections, so concurrent fresh contexts from the same runner IP can cause
`net::ERR_CONNECTION_REFUSED` / `ERR_EMPTY_RESPONSE` against a healthy pod.

Mitigations in this suite:

- `workers: 1` and `fullyParallel: false` (the route rate-limits per client IP;
  parallel fresh contexts would burst past the limit).
- `playwright/helpers/connection-budget.ts` enforces a minimum gap before page
  loads / fresh contexts on deployed targets (override with
  `PW_MIN_LOAD_INTERVAL_MS`; set `0` only on routes with raised limits).
- `globalSetup` pre-generates SSO session cache files once per configured
  provider (IDIR/BCeID/BCSC), sequentially, so scenarios restore sessions instead
  of doing repeated real IdP logins. Fallback fresh logins are serialized by a
  file lock and the TOTP window guard avoids Entra OTP replay.
- On deployed runs, browser contexts are reused per worker/kind to avoid repeated
  context-creation connection bursts; pages are still isolated per scenario.
