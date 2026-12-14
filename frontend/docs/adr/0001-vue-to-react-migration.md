# ADR 0001: Incremental Frontend Migration from Vue 3 to React 19

- **Status:** Proposed
- **Date:** 2026-12-14
- **Epic:** [bcgov/nr-forest-client#2661](https://github.com/bcgov/nr-forest-client/issues/2661)
- **Tracking Issue:** [bcgov/nr-forest-client#2664](https://github.com/bcgov/nr-forest-client/issues/2664)
- **Reference Implementation:** `bcgov/nr-waste-plus` (`frontend/`)
- **Related PR:** [bcgov/nr-forest-client#2641](https://github.com/bcgov/nr-forest-client/pull/2641) (Cognito/Amplify to BC Gov SSO `oidc-client-ts` and Playwright groundwork)

---

## 1. Context

The Forests Client Management System (`frontend/`) is currently built with Vue 3, `vue-router` 5, Vite 8, TypeScript 6, `@carbon/web-components`, `@bcgov-nr/nr-fsa-theme`, Vitest 5, and Cypress (component + E2E). It is served in production via Caddy (`frontend/Caddyfile`) with CSP `script-src` SHA-256 hashes generated at container startup by `frontend/setenv.sh`, and tested locally/in CI against WireMock (`frontend/stub/` and `frontend/stub-tests.ts`).

The sister application `bcgov/nr-waste-plus` uses React 19, Vite 8, `@carbon/react`, TanStack Router, TanStack Query, TanStack Form + `zod`, `axios`, Vitest 5 + Testing Library, and Playwright + `axe-playwright`. Aligning `nr-forest-client` with `nr-waste-plus` allows both teams to share patterns, component knowledge, testing practices, and tooling.

Additionally, PR `#2641` is migrating authentication from AWS Cognito/Amplify to BC Gov SSO / Keycloak (`oidc-client-ts`) and introducing root-level Playwright infrastructure (`e2e/`). This ADR accounts for both the `nr-waste-plus` target stack and the auth/testing direction established in `#2641`.

---

## 2. Decision: Incremental Coexistence Strategy

We will migrate `frontend/` **incrementally** using a **dual-framework Vite build** with **route-by-route cutover**, rather than a big-bang rewrite on a long-lived branch.

### Why incremental coexistence over a single cutover
1. **Continuous deployability:** Each milestone (application shell, shared components, and each of the 4 page groups) can be reviewed, merged to `main`, and deployed independently without blocking backend or feature work.
2. **Smaller blast radius:** Regressions are isolated to the specific route group being migrated.
3. **Objective E2E gate:** Porting the Cypress E2E suite to Playwright against the Vue app first (`#2665`) establishes a working behavioral, accessibility, and visual baseline before any React page is introduced.

### How Vue and React coexist during migration
- **Single Vite build (`frontend/vite.config.ts`):** Configure `@vitejs/plugin-react` alongside `@vitejs/plugin-vue`.
- **Pathname-based dual mounting:**
  - Once `#2666` (Application Shell) lands, a lightweight entrypoint in `frontend/src/main.ts` inspects `window.location.pathname` and mounts either the React root (TanStack Router) for migrated route prefixes or the Vue root (`vue-router`) for unmigrated routes.
  - Because `vue-router` and TanStack Router each manage browser history independently, **cross-framework navigation between a Vue route and a React route must trigger a full document navigation** (`window.location.assign(...)`) rather than an in-memory SPA push, ensuring each framework's router initializes cleanly for its owned routes.
- **No new Vue code:** Once `#2666` is merged, no new Vue components or pages are added.

---

## 3. Stack & Code Mapping

| Concern | Current (`nr-forest-client` Vue) | Target (`nr-waste-plus` / React 19) |
| --- | --- | --- |
| UI Framework | `vue` 3 | `react` 19, `react-dom` 19 |
| Design System | `@carbon/web-components`, `@carbon/icons-vue` | `@carbon/react`, `@carbon/icons-react`, `@carbon/pictograms-react` |
| Routing | `vue-router` (`src/routes.ts`) | `@tanstack/react-router` + `@tanstack/router-plugin` |
| Forms & Validation | Custom components + `src/helpers/validators/` + `vue-the-mask` | `@tanstack/react-form` + `zod` |
| Data Fetching & API | `axios` + `src/composables/useFetch.ts` + `src/services/ForestClientService.ts` + `DataFetcher.vue` | `axios` + `@tanstack/react-query` |
| Composables / Utilities | `src/composables/*` (`useElementVisibility`, `useFocus`, `useScreenSize`, `useSvg`, `useTheme`) + `@vueuse/core` | Custom React hooks (`useScreenSize`, `useTheme`, etc.) + standard DOM/browser APIs |
| HTML Sanitization | `vue-dompurify-html` | `dompurify` as a direct dependency (today it is only a transitive dependency pinned through `overrides`) |
| Unit & Component Tests | Vitest + `@vue/test-utils` + Cypress Component | Vitest + `@testing-library/react` + `@testing-library/user-event` |
| E2E & Accessibility Tests | Cypress E2E (`frontend/cypress/`) | Playwright (`@playwright/test`) + `axe-playwright` |
| Linting & Formatting | ESLint 9 + `eslint-plugin-vue` + Prettier | ESLint + `typescript-eslint` + `eslint-plugin-react-hooks` + `eslint-plugin-testing-library` + `@tanstack/eslint-plugin-query` + `stylelint` + Prettier |

---

## 4. Routing, Auth, & State Handoff

`frontend/src/routes.ts` defines ~17 routes across three identity providers (`idir`, `bceidbusiness`, `bcsc`) with:
- **Route guards:** `requireAuth`, `showLoggedIn`, `visibleTo` (provider array or `{ idirRoles: string[] | boolean }`), `featureFlagged`, and `showUnauthorized` (for IDIR users with a client role lacking permission for a specific route).
- **Post-login redirect (`fd_to`):** Stored in `localStorage` under `targetPath` and `userProviderInfo`.
- **Route state handoff:** `/client-created` (`FormStaffConfirmationPage`) and `/client-submitted/:submissionId` (`FormStaffProcessingPage`) read `clientNumber`, `clientEmail`, and `notifyClientInd` from `history.state`.

### Migration rules for state & auth
1. **Auth contract & `UserManager` session persistence:** Align with PR `#2641` (`oidc-client-ts` `UserManager` + `ForestClientUserSession` contract: `loadUser`, `loadDetails`, `loadAuthorities`, `token`, and `VITE_MOCK_AUTH`). Because `UserManager` persists session state in browser storage, full-document navigations (`window.location.assign(...)`) between Vue and React routes preserve the authenticated session without re-logging in. Do not build new React code against AWS Amplify if `#2641` has landed or is imminent.
2. **Guard & callback parity during coexistence:** While both routers coexist, TanStack Router's `beforeLoad` guards must mirror `vue-router`'s `beforeEach` logic (`requireAuth`, `showLoggedIn`, `visibleTo`, `featureFlagged`, `showUnauthorized`, and OIDC callback / `fd_to` handling).
3. **Preserving `history.state`:** Keep confirmation/processing pages (`FormStaffConfirmationPage`, `FormStaffProcessingPage`) in the same migration group as `FormStaffPage` (`#2671`), and pass `clientNumber`, `clientEmail`, and `notifyClientInd` via TanStack Router location state (backed by `history.state`).
4. **Preserving `localStorage` keys:** Continue using `targetPath` and `userProviderInfo` in `localStorage` so `fd_to` post-login redirects and logout provider tracking work identically across Vue and React routes during coexistence.

---

## 5. Intentional Differences from `nr-waste-plus`

| Area | `nr-waste-plus` | `nr-forest-client` Decision | Reason |
| --- | --- | --- | --- |
| **Authentication** | AWS Amplify (`aws-amplify`) | `oidc-client-ts` (BC Gov SSO / Keycloak) per `#2641` | `nr-forest-client` is actively migrating off Cognito/Amplify in `#2641`; React shell must target the new SSO adapter. |
| **Runtime Config & CSP** | `nr-waste-plus` config loader | Keep `frontend/setenv.sh` + `frontend/Caddyfile` + `VITE_*` / `localStorage` (`CoreConstants.ts`) | Existing OpenShift deployment and Caddy CSP `script-src` SHA-256 hash generation depend on `setenv.sh` (`ENTRY_CHKSM` / `DATA_CHKSM`) and `Caddyfile`. Note: `setenv.sh` hashes the first `/srv/assets/*.js` file, so Vite bundle/chunking changes must remain compatible. |
| **Theme Package** | `@bcgov-nr/nr-theme` | Evaluate `@bcgov-nr/nr-fsa-theme` compatibility with `@carbon/react` first; switch to `@bcgov-nr/nr-theme` only if `@bcgov-nr/nr-fsa-theme` lacks required React/Carbon v11 tokens | Minimizes unintended visual drift against the existing Vue visual baseline. *(Confirm during `#2666`.)* |
| **Toolchain Versions** | `vite` 8, `typescript` ~5.9, `eslint` 10, `vitest` 5 | Keep `vite` 8, `vitest` 5, `typescript` ~6.0 (or pin to `~5.9` only if React/TanStack plugins require it), `eslint` 9/10 | `nr-forest-client` is already on Vite 8 / Vitest 5 / TypeScript 6; avoid unnecessary downgrades unless a plugin is incompatible. |
| **Playwright & Stubs** | `frontend/stub/` + `frontend/playwright.config.ts` | Reuse existing `frontend/stub/` + `frontend/stub-tests.ts` WireMock setup, and align Playwright config/auth helpers with `#2641`'s `e2e/` (`playwright-bdd`) groundwork | Preserves all existing WireMock test data and avoids duplicating Playwright auth/TOTP helpers. |

---

## 5a. Test & Selector Contract

- **Preservation of `data-test` keys:** `#2641` introduces the `data-test` key scheme (`fieldKey` / `sectionKey`) in `frontend/src/helpers/testKeys.ts` (source of truth), mirrored on the e2e side in `e2e/playwright/helpers/test-keys.ts`; the two must agree byte-for-byte. The frontend helper does not exist on `main` yet, so this ADR assumes `#2641` is merged first. Every existing `data-test` attribute, and every key produced by `testKeys.ts`, must be preserved 1:1 in the React components so selectors remain stable across Vue and React releases.
- **`frontend/` Playwright + WireMock (`#2665`) vs. root `e2e/` (`playwright-bdd` from `#2641`):**
  - **`frontend/` Playwright + WireMock (`#2665`):** Replaces Cypress E2E for fast, deterministic, offline UI-flow, visual-regression, and `axe-playwright` accessibility checks using `frontend/stub/`, `frontend/stub-tests.ts`, and `VITE_MOCK_AUTH`.
  - **Root `e2e/` (`playwright-bdd`):** Runs end-to-end BDD scenarios against deployed/live environments with real BC Gov SSO authentication.
  - Both suites share the same `data-test` selector contract (`frontend/src/helpers/testKeys.ts` mirrored by `e2e/playwright/helpers/test-keys.ts`) and auth helper conventions.

---

## 6. Reuse from `nr-waste-plus`

- **Reuse by pattern (copy/adapt, no new shared npm package):**
  - ESLint, Stylelint, TypeScript, and Vitest + Testing Library configuration patterns.
  - TanStack Router, TanStack Query, and TanStack Form + `zod` project structure.
  - Playwright configuration pattern (per-role projects, mock auth mode, `axe-playwright` accessibility project) and the Vitest + Playwright coverage merge script (`scripts/merge-coverage.cjs` approach).
- **Why no new shared npm package right now:** Extracting a shared package adds cross-repo release overhead during an active migration. Revisit after `#2673` if components stabilize across both repos.

---

## 7. Page Migration Order

Pages are migrated in four independently releasable groups after `#2664` (ADR), `#2665` (Playwright baseline), `#2666` (Shell + public/error pages), and `#2667` (Shared components & hooks):

1. **Group 1 — External Client Forms (`#2668`):** `FormBCeIDPage`, `FormBCSCPage`, `FormSubmittedPage` (`bceidbusiness`, `bcsc`).
2. **Group 2 — Staff Search & Client Details (`#2669`):** `SearchPage`, `ClientDetailsPage` (`idir`).
3. **Group 3 — Staff Submissions & Review (`#2670`):** `SubmissionListPage`, `SubmissionReviewPage` (`idir`).
4. **Group 4 — Staff Client Creation (`#2671`):** `FormStaffPage`, `FormStaffConfirmationPage`, `FormStaffProcessingPage` (`idir`).

Each group PR must include Vitest + Testing Library unit/component tests, pass the Playwright E2E suite, pass `axe-playwright` with no new violations, and match the visual baseline.

---

## 8. Baselines & Acceptance Targets

Before migrating the first page (`#2668`), the following baselines must be recorded and maintained:

- **Test Coverage:** `frontend/package.json` currently sets `nyc.check-coverage: true` with `lines: 40`. Record the actual pre-migration merged coverage percentage (`npm run coverage`) in `#2665` / `#2672` and ensure the final merged Vitest + Playwright coverage meets or exceeds it (and at minimum >= 40% lines).
- **Bundle Size & Load Performance:** Vue baseline captured on `main` (commit `d73752e94`) with `npx vite build`:

  | Asset | Size | Gzip |
  | --- | --- | --- |
  | `index-*.js` (single entry chunk) | 3,527.87 kB | 549.21 kB |
  | `index-*.css` | 747.85 kB | 82.74 kB |
  | `FormStaffProcessingPage-*.js` (lazy chunk) | 1.72 kB | 1.01 kB |

  Fonts (`BCSans-*.woff`, ~380-490 kB each) and the landing image (~1 MB) are static assets and excluded from the comparison. The final React-only build in `#2672` must not exceed these JS/CSS sizes. Load-time metrics (for example Lighthouse LCP/TBT on the landing page) still need to be recorded before `#2666`.
  - **Chunking constraint:** The Vue build produces a single 3.5 MB entry chunk (Vite warns about chunks over 500 kB). `setenv.sh` hashes the first file matched by `/srv/assets/*.js`, so introducing React code splitting must keep `ENTRY_CHKSM` pointing at the intended entry file.
- **Accessibility & Visual Baseline:** Captured by `#2665` using `axe-playwright` and Playwright screenshots against the Vue app.

---

## 9. Rollback Plan

Because each milestone (`#2666`–`#2671`) is an independent PR merged to `main`:
1. **Immediate rollback:** Revert the offending milestone PR on `main` and redeploy via the existing OpenShift pipeline. Since unmigrated routes remain in Vue and no backend API contract changes are introduced, reverting a single group PR restores the previous Vue route cleanly.
2. **Partial-migration safety:** Each PR must verify both migrated React routes and remaining Vue routes in Playwright before merge so `main` is always safe to release or roll back.

---

## 10. Consequences & Next Steps

- **Blocked by this ADR:** `#2666` (Tooling & App Shell) and `#2667` (Shared Components & Hooks) cannot start until this ADR is reviewed and merged.
- **Parallel work:** `#2665` (Port Cypress E2E to Playwright against Vue) can proceed in parallel with ADR review (coordinating with `#2641`'s `e2e/` changes).
- **Cleanup:** Once `#2668`–`#2671` and `#2672` (CI/CD & deployment verification) are complete, `#2673` removes all Vue, `@carbon/web-components`, and Cypress packages, configs, and scripts, and updates `frontend/README.md`.
