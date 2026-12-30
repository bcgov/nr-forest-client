# ADR 0001: Incremental Frontend Migration from Vue 3 to React 19

- **Status:** Proposed
- **Approver:** TBD (to be named before this ADR is merged)
- **Date:** 2026-12-14
- **Epic:** [bcgov/nr-forest-client#2661](https://github.com/bcgov/nr-forest-client/issues/2661)
- **Tracking Issue:** [bcgov/nr-forest-client#2664](https://github.com/bcgov/nr-forest-client/issues/2664)
- **Reference Implementation:** `bcgov/nr-waste-plus` (`frontend/`) at commit `619a90e32e7256ff07f83363110ee0921b78c806` (2026-12-10). Versions in this ADR are the ones resolved in that commit's `frontend/package-lock.json`.
- **Related PR:** [bcgov/nr-forest-client#2641](https://github.com/bcgov/nr-forest-client/pull/2641) (Cognito/Amplify to BC Gov SSO `oidc-client-ts` and Playwright groundwork)

---

## 1. Context

The Forests Client Management System (`frontend/`) is currently built with Vue 3, `vue-router` 5, Vite 8, TypeScript 6, `@carbon/web-components`, `@bcgov-nr/nr-fsa-theme`, Vitest 5, and Cypress (component + E2E). It is served in production via Caddy (`frontend/Caddyfile`), and tested locally/in CI against WireMock (`frontend/stub/` and `frontend/stub-tests.ts`).

The sister application `bcgov/nr-waste-plus` uses React 19, Vite 8, `@carbon/react`, TanStack Router, TanStack Query, TanStack Form + `zod`, `axios`, Vitest 5 + Testing Library, and Playwright + `axe-playwright`. Aligning `nr-forest-client` with `nr-waste-plus` allows both teams to share patterns, component knowledge, testing practices, and tooling.

Additionally, PR `#2641` is migrating authentication from AWS Cognito/Amplify to BC Gov SSO / Keycloak (`oidc-client-ts`) and introducing root-level Playwright infrastructure (`e2e/`). This ADR accounts for both the `nr-waste-plus` target stack and the auth/testing direction established in `#2641`.

---

## 2. Decision: Incremental Coexistence Strategy

We will migrate `frontend/` **incrementally** using a **dual-framework Vite build** with **route-by-route cutover**, rather than a big-bang rewrite on a long-lived branch.

### Why incremental coexistence over a single cutover
1. **Continuous deployability:** Each milestone (tooling/coexistence, application shell/auth/API, shared components, pilot pages, and each of the 5 remaining page groups) can be reviewed, merged to `main`, and deployed independently without blocking backend or feature work.
2. **Smaller blast radius:** Regressions are isolated to the specific route group being migrated.
3. **Objective E2E gate:** Porting the Cypress E2E suite to Playwright against the Vue app first (`#2665`) establishes a working behavioral, accessibility, and visual baseline before any React page is introduced.

### How Vue and React coexist during migration
- **Single Vite build (`frontend/vite.config.ts`):** Configure `@vitejs/plugin-react` alongside `@vitejs/plugin-vue`.
- **Pathname-based dual mounting:**
  - Once `#2666` (Tooling & Coexistence Build) and `#2686` (Application Shell, Auth & API Client) land, a lightweight entrypoint in `frontend/src/main.ts` inspects `window.location.pathname` and mounts either the React root (TanStack Router) for migrated route prefixes or the Vue root (`vue-router`) for unmigrated routes.
  - Because `vue-router` and TanStack Router each manage browser history independently, **cross-framework navigation between a Vue route and a React route must trigger a full document navigation** (`window.location.assign(...)`) rather than an in-memory SPA push, ensuring each framework's router initializes cleanly for its owned routes.
- **No new Vue code:** Once `#2666` / `#2686` are merged, no new Vue components or pages are added.
- **Lazy-loaded roots:** The dispatcher loads the owning framework with a dynamic `import()`, so a page downloads only Vue or only React, not both. This keeps the initial load of each route close to today's, even though the build contains both.
- **Project layout:** React code lives under `frontend/src/react/` with the `nr-waste-plus` sub-folders inside it (`routes/`, `components/`, `context/`, `config/`, `hooks/`, `routing/`, `pages/`) and an `@react/` alias. The existing tree already uses `src/routes.ts`, `src/components/`, `src/helpers/`, `src/composables/` and `src/pages/`, and a `src/routes/` folder would clash with the `@/routes` module. `#2673` decides whether to move `src/react/*` up to `src/`.
- **Path ownership:** One module holds the table of every path and alias with its owning router (section 4). Unmatched paths go to Vue, whose catch-all redirects to `/notfound`. After the pilot (`#2687`), `/notfound` is owned by React. `#2673` flips the default owner to React.

### Alternatives considered
1. **Single cutover (rewrite on one long-lived branch):** rejected. Nothing can be released until everything is done, there is no objective baseline to compare against, and one regression blocks the whole migration.
2. **Two static builds routed by path prefix in Caddy, on one origin:** rejected for now. It would keep the two frameworks out of one entry chunk, and localStorage and the OIDC session would stay shared on one origin. But it needs two `index.html` files, two Vite and Vitest configurations, two runtime-config injections (`/data/config.js`) and a Caddy rule per route, and it still shares code between the builds (`CoreConstants`, `ForestClientUserSession`, validators). Caddy also cannot resolve routes that the client decides by provider: `/` is an alias of `/new-client` and `/new-client-bcsc`, and `/dashboard`, `/callback` and `/authCallback` finish the OIDC sign-in for either app. The bundle risk that motivated it is handled instead by the lazy-loaded roots above and by the per-route budget in section 8.
   - **Revisit if:** `#2666` shows that one build cannot meet the size budget or the CSP, or that the two Vite plugins cannot share one configuration. Path-prefix routing is the fallback, and that decision is recorded in `#2666`.
3. **Dual build with route-by-route cutover (chosen):** one `index.html`, one image, one CSP, and one place for runtime config.

---

## 3. Stack & Code Mapping

| Concern | Current (`nr-forest-client` Vue) | Target (`nr-waste-plus` / React 19) |
| --- | --- | --- |
| UI Framework | `vue` 3 | `react` 19, `react-dom` 19 |
| Design System | `@carbon/web-components`, `@carbon/icons-vue` | `@carbon/react`, `@carbon/icons-react`, `@carbon/pictograms-react` |
| Routing | `vue-router` (`src/routes.ts`) | `@tanstack/react-router` + `@tanstack/router-plugin` |
| Forms & Validation | Custom components + `src/helpers/validators/` + `vue-the-mask` | `@tanstack/react-form` + `zod` |
| Data Fetching & API | `axios` + `src/composables/useFetch.ts` + `src/services/ForestClientService.ts` + `DataFetcher.vue` | `axios` + `@tanstack/react-query` |
| Composables / Utilities | `src/composables/*` (`useElementVisibility`, `useFocus`, `useScreenSize`, `useSvg`, `useTheme`) + `@vueuse/core` | Custom React hooks. `@vueuse/core` replacements: `useLocalStorage` becomes a `useLocalStorage` hook over `useSyncExternalStore` (keys `targetPath`, `userProviderInfo`, `forest-client-theme` unchanged); `useMediaQuery` becomes a `matchMedia` hook (behind `useScreenSize`); `useColorMode` becomes the `useTheme` hook and must stay compatible with `public/theme-init.js` (`data-carbon-theme` g10 / g100); `useIntersectionObserver` becomes an `IntersectionObserver` hook (behind `useElementVisibility`); `useEventBus` is covered by the next row |
| Event channels | `useEventBus` channels: `modal-notification`, `toast-notification`, `overlay-event`, `error-notification`, `submission-error-notification`, `fuzzy-error-notification`, `exit-notification`, `revalidate-bus`, `progress-indicator-bus` | `NotificationProvider` + `eventBridge` (`nr-waste-plus` `src/context/notification/`) for modal, toast and error messages; a loading-overlay context owned by the shell; TanStack Form `onChangeListenTo` / `form.validate*` for revalidation. No global bus remains. Per-channel table in `#2667` |
| Input masks and shadow-DOM workarounds | `v-masked` (`vue-the-mask`, custom tokens `N` and `U` in `helpers/CustomDirectives.ts`), `v-shadow`, and `::part(...)` rules in the SCSS | Masking library with the same `N` and `U` tokens (proposed `react-imask`); `v-shadow` dropped because `@carbon/react` does not use shadow DOM; `::part` rules rewritten with Carbon React selectors. Details in `#2667` |
| Web components | 57 distinct `cds-*` tags | `@carbon/react` equivalents, mapped tag by tag in `#2667` |
| HTML Sanitization | `vue-dompurify-html` (27 uses) with the `main.ts` hook that sets `target="_blank"` and `rel="noopener"` on every sanitized node (`afterSanitizeAttributes`) | One wrapper component around `dompurify` (added as a direct dependency; today it is only a transitive dependency pinned through `overrides`) that applies the same `afterSanitizeAttributes` hook (`target="_blank"`, `rel="noopener"`), so no component calls DOMPurify directly |
| Unit & Component Tests | Vitest + `@vue/test-utils` + Cypress Component | Vitest + `@testing-library/react` + `@testing-library/user-event` |
| E2E & Accessibility Tests | Cypress E2E (`frontend/cypress/`) | Playwright (`@playwright/test`) + `axe-playwright` |
| Linting & Formatting | ESLint 9 + `eslint-plugin-vue` + Prettier | ESLint 9 + `typescript-eslint` + `eslint-plugin-react-hooks` + `eslint-plugin-testing-library` + `@tanstack/eslint-plugin-query` + `stylelint` + Prettier |

### 3a. Pinned versions

New React-side packages are installed at the exact versions resolved in the `nr-waste-plus` lockfile at the reference commit, with no `^` or `~` range. Packages the app already has keep their current lockfile versions.

| Package | Version |
| --- | --- |
| `react`, `react-dom` | 19.3.1 |
| `@carbon/react` | 1.121.0 |
| `@carbon/icons-react` | 11.92.0 |
| `@carbon/pictograms-react` | 11.114.0 |
| `@tanstack/react-router` | 1.170.46 |
| `@tanstack/router-plugin` | 1.170.0 |
| `@tanstack/react-query` | 5.108.4 |
| `@tanstack/react-form` | 1.33.6 |
| `@tanstack/eslint-plugin-query` | 5.108.4 |
| `zod` | 4.6.7 |
| `@vitejs/plugin-react` | 6.3.0 |
| `@testing-library/react` | 16.3.3 |
| `@testing-library/user-event` | 14.6.13 |
| `@testing-library/dom` | 10.4.2 |
| `@playwright/test` | 1.65.2 (use the same version in `frontend/` and root `e2e/`; `#2641` uses 1.65.1) |
| `axe-playwright` | 2.2.2 |
| `v8-to-istanbul` | 9.3.0 |
| `eslint-plugin-react-hooks` | 7.1.1 |
| `eslint-plugin-testing-library` | 7.16.3 |
| `stylelint` | 18.1.0 |
| `vite` (current) | 8.3.3 (`nr-waste-plus`: 8.4.0) |
| `vitest`, `@vitest/coverage-v8` (current) | 5.0.5 (`nr-waste-plus`: 5.1.2) |
| `typescript` (current) | 6.0.2 (`nr-waste-plus`: 5.9.3) |
| `eslint` (current) | 9.39.4 (`nr-waste-plus`: 10.16.0) |
| `@carbon/styles` | must rise from 1.67.0 to at least 1.120.0, because `@carbon/react` 1.121.0 requires `^1.120.0` |

---

## 4. Routing, Auth, & State Handoff

`frontend/src/routes.ts` defines 17 routes across three identity providers (`idir`, `bceidbusiness`, `bcsc`) with:
- **Route guards:** `requireAuth`, `showLoggedIn`, `visibleTo` (provider array or `{ idirRoles: string[] | boolean }`), `featureFlagged`, and `showUnauthorized` (for IDIR users with a client role lacking permission for a specific route).
- **Post-login redirect (`fd_to`):** Stored in `localStorage` under `targetPath` and `userProviderInfo`.
- **Route state handoff:** `/client-created` (`FormStaffConfirmationPage`) and `/client-submitted/:submissionId` (`FormStaffProcessingPage`) read `clientNumber`, `clientEmail`, and `notifyClientInd` from `history.state`.
- **OIDC and logout paths:** `/dashboard` has the aliases `/callback` and `/authCallback` (both added in PR `#2641`; `/authCallback` is the OIDC redirect URI), and `/logout` is the final leg of sign-out. These paths must keep reaching the router that owns `UserLoadingPage` and `LogoutPage` in every release.

### Path ownership

Every path has one owning router and moves in one task. Unmatched paths go to Vue until `#2673`.

| Path (aliases) | Page | Task that moves it |
| --- | --- | --- |
| `/landing` | `LandingPage` | `#2687` |
| `/dashboard` (`/callback`, `/authCallback`) | `UserLoadingPage` | `#2687` |
| `/logout` | `LogoutPage` | `#2687` |
| `/error` | `ErrorPage` | `#2687` |
| `/notfound` | `NotFoundPage` | `#2687` |
| `/unauthorized` | `UnauthorizedErrorPage` | `#2687` |
| `/:pathMatch(.*)*` | redirects to `/notfound` | `#2687` owns `/notfound`; the catch-all itself flips in `#2673` |
| `/new-client` (alias `/`) | `FormBCeIDPage` | `#2668` |
| `/new-client-bcsc` (alias `/`) | `FormBCSCPage` | `#2668` |
| `/form-submitted` | `FormSubmittedPage` | `#2668` |
| `/search` | `SearchPage` | `#2669` |
| `/clients/details/:id` | `ClientDetailsPage` | `#2688` |
| `/submissions` | `SubmissionListPage` | `#2670` |
| `/submissions/:id` | `SubmissionReviewPage` | `#2670` |
| `/new-client-staff` | `FormStaffPage` | `#2671` |
| `/client-created` | `FormStaffConfirmationPage` | `#2671` |
| `/client-submitted/:submissionId` | `FormStaffProcessingPage` | `#2671` |

Both forms share the `/` alias and the guards pick the page by provider, so the React index route must redirect each provider to its own form.

### Migration rules for state & auth
1. **Auth contract & `UserManager` session persistence:** Align with PR `#2641` (`oidc-client-ts` `UserManager` + `ForestClientUserSession` contract: `loadUser`, `loadDetails`, `loadAuthorities`, `token`, and `VITE_MOCK_AUTH`). Because `UserManager` persists session state in browser storage, full-document navigations (`window.location.assign(...)`) between Vue and React routes preserve the authenticated session without re-logging in. Do not build new React code against AWS Amplify if `#2641` has landed or is imminent.
2. **Guard & callback parity during coexistence:** While both routers coexist, TanStack Router's `beforeLoad` guards must mirror `vue-router`'s `beforeEach` logic (`requireAuth`, `showLoggedIn`, `visibleTo`, `featureFlagged`, `showUnauthorized`, and OIDC callback / `fd_to` handling).
3. **Preserving `history.state`:** Keep confirmation/processing pages (`FormStaffConfirmationPage`, `FormStaffProcessingPage`) in the same migration group as `FormStaffPage` (`#2671`), and pass `clientNumber`, `clientEmail`, and `notifyClientInd` via TanStack Router location state (backed by `history.state`).
4. **Preserving `localStorage` keys:** Continue using `targetPath`, `userProviderInfo` and `forest-client-theme` (read by `public/theme-init.js`) in `localStorage` so `fd_to` post-login redirects, logout provider tracking and the saved theme work identically across Vue and React routes during coexistence.

---

## 5. Intentional Differences from `nr-waste-plus`

| Area | `nr-waste-plus` | `nr-forest-client` Decision | Reason |
| --- | --- | --- | --- |
| **Authentication** | AWS Amplify (`aws-amplify`) | `oidc-client-ts` (BC Gov SSO / Keycloak) per `#2641` | `nr-forest-client` is actively migrating off Cognito/Amplify in `#2641`; React shell must target the new SSO adapter. |
| **Runtime Config & CSP** | `nr-waste-plus` config loader | Keep `frontend/Caddyfile` + `VITE_*` / `localStorage` (`CoreConstants.ts`). `frontend/setenv.sh` and the `ENTRY_CHKSM` / `DATA_CHKSM` hashes are removed in `#2666` (section 11). | Existing OpenShift deployment, runtime config injection, and Caddy CSP headers depend on the `Caddyfile`. The two hashes never matched anything, so removing them changes no behavior. Preserve runtime config behavior and validate the deployed CSP. |
| **Theme Package** | `@bcgov-nr/nr-theme` (1.9.1) | **Keep `@bcgov-nr/nr-fsa-theme` (1.2.0) for the migration.** Follow the React usage in its README (`custom.scss` and a Carbon `ClassPrefix`) and check that the tokens render. | The app's `global.scss` builds its light and dark themes (`g10` / `g100`) from `@bcgov-nr/nr-fsa-theme/design-tokens/*` (type family, themes, button, tag and notification overrides), and the theme toggle depends on them. Switching packages would change the visuals in a migration that promises no visual change. Moving to `@bcgov-nr/nr-theme` is a separate change after `#2673`, with its own visual re-baseline. |
| **Carbon styles** | `@carbon/styles` 1.120.0 (via `@carbon/react` 1.121.0) | Raise the app's `@carbon/styles` from 1.67.0 to at least 1.120.0 in `#2666` | `@carbon/react` 1.121.0 requires `^1.120.0`. The Vue side (`@carbon/web-components` 2.12.0) keeps its own nested `@carbon/styles` 1.63.1, but it uses the CSS compiled from `global.scss`, so check the Vue pages against the visual baseline when the top-level version moves. |
| **Toolchain Versions** | `vite` 8.4.0, `typescript` 5.9.3, `eslint` 10.16.0, `vitest` 5.1.2 | Keep the current `vite` 8.3.3, `vitest` 5.0.5, **`typescript` ~6.0.2** and **`eslint` 9.39.4** (see section 3a for every pinned version) | The app is already on these versions and nothing on the React side needs a downgrade or an upgrade. TypeScript 6.0.2 is the chosen version because `typescript-eslint` 8.70.0 already lints the app with it; `#2666` verifies TanStack packages type-check under it and records the result. ESLint 9.39.4 is the chosen version because ESLint 10 is not needed to lint React and upgrading it during the migration would mix two changes; the ESLint 10 move is revisited in `#2673` once `eslint-plugin-vue` is removed. |
| **Playwright spec location** | Colocated with the component: `src/**/*.e2e.test.tsx` and `*.a11y.test.tsx` (`testDir: './src'`) | `frontend/tests/e2e/<Name>.e2e.test.ts` and `frontend/tests/a11y/<Name>.a11y.test.ts` | The Playwright specs cover whole pages that move between the Vue and React trees, so colocating them would split them across two source trees. `frontend/tests/` already holds the unit and component tests. The suffixes match `nr-waste-plus`. |
| **Playwright & Stubs** | `frontend/stub/` + `frontend/playwright.config.ts` | Reuse existing `frontend/stub/` + `frontend/stub-tests.ts` WireMock setup, and align Playwright config/auth helpers with `#2641`'s `e2e/` (`playwright-bdd`) groundwork | Preserves all existing WireMock test data and avoids duplicating Playwright auth/TOTP helpers. |

---

## 5a. Test & Selector Contract

- **Preservation of `data-test` keys and dual-framework BDD locator adapter:** `#2641` introduces the `data-test` key scheme (`fieldKey` / `sectionKey`) in `frontend/src/helpers/testKeys.ts` (source of truth), mirrored on the e2e side in `e2e/playwright/helpers/test-keys.ts`; the two must agree byte-for-byte. The frontend helper does not exist on `main` yet, so this ADR assumes `#2641` is merged first. Every existing `data-test` attribute, and every key produced by `testKeys.ts`, must be preserved 1:1 in the React components. However, preserving `data-test` values alone is not sufficient for the root BDD suite: `e2e/playwright/helpers/form.ts` currently scopes keyed field locators to Carbon Web Components (`cds-text-input`, `cds-textarea`, `cds-combo-box`, `cds-dropdown`, `cds-multi-select`, `[part='trigger-button']`, `cds-combo-box-item`), which will not match `@carbon/react` controls. Before the first React page cutover (`#2687`), `e2e/playwright/helpers/form.ts` must add a dual-framework locator/interaction adapter supporting both `cds-*` web components and `@carbon/react` controls.
- **`frontend/` Playwright + WireMock (`#2665`) vs. root `e2e/` (`playwright-bdd` from `#2641`):**
  - **`frontend/` Playwright + WireMock (`#2665`):** Replaces Cypress E2E for fast, deterministic, offline UI-flow, visual-regression, and `axe-playwright` accessibility checks using `frontend/stub/`, `frontend/stub-tests.ts`, and `VITE_MOCK_AUTH`.
  - **Root `e2e/` (`playwright-bdd`):** Runs end-to-end BDD scenarios against deployed/live environments with real BC Gov SSO authentication.
  - Both suites share the same `data-test` selector contract (`frontend/src/helpers/testKeys.ts` mirrored by `e2e/playwright/helpers/test-keys.ts`) and auth helper conventions.

---

## 6. Reuse from `nr-waste-plus`

- **Reuse by pattern (copy/adapt, no new shared npm package):**
  - ESLint, Stylelint, TypeScript, and Vitest + Testing Library configuration patterns.
  - TanStack Router, TanStack Query, and TanStack Form + `zod` project structure.
  - Playwright configuration pattern (per-role projects, mock auth mode, `axe-playwright` accessibility project) and the coverage method: browser V8 coverage (`page.coverage` + `v8-to-istanbul`, `src/config/tests/coverage.setup.ts`) merged with Vitest V8 coverage by `scripts/merge-coverage.cjs`. `vite-plugin-istanbul` / `VITE_COVERAGE` is not extended to React and is removed in `#2673`.
- **Why no new shared npm package right now:** Extracting a shared package adds cross-repo release overhead during an active migration. Revisit after `#2673` if components stabilize across both repos.

---

## 7. Page Migration Order

Per `#2661`, foundational infrastructure lands first (`#2664` ADR, `#2665` Playwright baseline, `#2666` React tooling & coexistence build, `#2686` Application shell, auth & API client, and `#2667` Shared components & hooks), followed by the pilot and five independently releasable page groups:

1. **Pilot — Public, Loading & Error Pages (`#2687`):** `LandingPage`, `UserLoadingPage`, `LogoutPage`, `ErrorPage`, `NotFoundPage`, `UnauthorizedErrorPage` (proves coexistence end-to-end; blocked by `#2665` and `#2686`).
2. **Group 1 — External Client Forms (`#2668`):** `FormBCeIDPage`, `FormBCSCPage`, `FormSubmittedPage` (`bceidbusiness`, `bcsc`).
3. **Group 2 — Staff Search (`#2669`):** `SearchPage` (`idir`).
4. **Group 3 — Staff Client Details (`#2688`):** `ClientDetailsPage` (`idir`).
5. **Group 4 — Staff Submissions & Review (`#2670`):** `SubmissionListPage`, `SubmissionReviewPage` (`idir`).
6. **Group 5 — Staff Client Creation (`#2671`):** `FormStaffPage`, `FormStaffConfirmationPage`, `FormStaffProcessingPage` (`idir`).

Each page PR must include Vitest + Testing Library unit/component tests, pass the Playwright E2E suite, pass `axe-playwright` with no new violations, and match the visual baseline.

### Working rules during the migration

Kept in sync with `#2661`:
1. **Shared components:** `components.d.ts` auto-registers 26 Vue components, used by most Vue pages. A component counts as migrated only when a React version exists and no Vue file uses the Vue original. The Vue originals stay until the last consumer moves, and `#2673` removes them.
2. **Changes to Vue pages:** bug fixes are allowed in pages that have not started migrating. Once a page task starts, only changes agreed in that task are allowed. Every fix merged after the baseline commit is ported to the React version and updates the Playwright specs in the same PR.
3. **Vue defects:** port observable behavior. Fix a defect only if it crashes or blocks accessibility. Otherwise copy the behavior, list the defect in the page task, and file a separate bug.
4. **Staff creation pages:** `FormStaffPage`, `FormStaffConfirmationPage` and `FormStaffProcessingPage` pass `clientNumber`, `clientEmail` and `notifyClientInd` through `history.state`, which a full-page navigation drops. They move in one release (`#2671`).
5. **Large page tasks:** a task that needs several PRs merges them dark and flips the route in the last one (`#2688`, `#2671`).

---

## 8. Baselines & Acceptance Targets

Before merging the first React page migration (`#2687` pilot), the `#2665` Vue baseline must be completed and recorded:

- **Test Coverage:** Two thresholds are configured today. `frontend/nyc.config.json` sets 80% for `lines`, `branches`, `functions` and `statements`, and `npm run coverage` passes that file to `nyc` (`--config nyc.config.json`). The `nyc` block in `frontend/package.json` sets 40% `lines`. This ADR treats the stricter 80% on all four metrics as the floor, and lowering it needs an explicit decision recorded here.
  - **Owner:** `#2665` measures the baseline once, on Vue, with the target method (Vitest V8 coverage + Playwright V8 coverage merged by `scripts/merge-coverage.cjs`). It also records the figure from the legacy `npm run coverage` run, and confirms whether the CI job fails below the thresholds today.
  - `#2672` compares the final result with that baseline and does not measure a second one.
- **Bundle Size & Load Performance:** Vue baseline captured on `main` (commit `d73752e94`) with `npx vite build`:

  | Asset | Size | Gzip |
  | --- | --- | --- |
  | `index-*.js` (single entry chunk) | 3,527.87 kB | 549.21 kB |
  | `index-*.css` | 747.85 kB | 82.74 kB |
  | `FormStaffProcessingPage-*.js` (lazy chunk) | 1.72 kB | 1.01 kB |

  Fonts (`BCSans-*.woff`, ~380-490 kB each) and the landing image (~1 MB) are static assets and excluded from the comparison. Because the dispatcher lazy-loads each framework (section 2), two figures are tracked: the total JS and CSS in `dist/assets`, and the JS and CSS downloaded on the first load of each route (measured with Lighthouse or the Playwright network log).
  - **During coexistence:** both frameworks ship, so `#2666` sets a budget for the total from the measured React runtime cost and adds the size check to CI before the pilot (`#2687`).
  - **Final:** the React-only build in `#2672` must not exceed the Vue sizes above.
  - **Load time:** Lighthouse LCP and TBT on `/landing` (median of 5 runs, mobile preset) are recorded in `#2665` before `#2687` merges, and must be no worse than +10% (proposed).
  - **CSP:** because `frontend/Caddyfile` includes `script-src 'self'`, same-origin Vite entry and lazy chunks are already permitted, so code splitting in React is not constrained by the CSP. The `ENTRY_CHKSM` and `DATA_CHKSM` hashes that `setenv.sh` used to add are removed in `#2666` (section 11). The deployed CSP headers must still be validated.
- **Accessibility & Visual Baseline:** Captured by `#2665` against the Vue app before `#2687` merges.
  - **Accessibility:** `axe-playwright` through the `nr-waste-plus` helper, with tags `wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa` (the helper runs only the first two). The rule is zero new violations, compared by rule id and selector.
  - **Visual:** Playwright screenshots generated on the `ubuntu-26.04` CI runner, with dynamic data masked and a `maxDiffPixelRatio` of 0.01 (proposed).

---

## 9. Rollback Plan

Because each milestone (`#2666`, `#2686`, `#2667`, `#2687`, `#2668`, `#2669`, `#2688`, `#2670`, `#2671`) is an independent PR merged to `main`:
1. **Leaf page-group rollback:** A page-group PR with no downstream dependents (`#2668`, `#2669`, `#2688`, `#2670`, `#2671`, or `#2687` before `#2668`+ land) can be reverted directly on `main` and redeployed via the existing OpenShift pipeline, restoring the previous Vue route cleanly.
2. **Prerequisite rollback:** Once downstream page PRs depend on `#2666` (tooling/coexistence), `#2686` (shell/auth/API), or `#2667` (shared components), reverting a prerequisite alone would leave those pages broken. Roll back by reverting dependent PRs in reverse dependency order, or by redeploying a compatible known-good release.
3. **Partial-migration safety:** Each PR must verify both migrated React routes and remaining Vue routes in Playwright before merge so `main` is always safe to release or roll back.

---

## 10. Consequences & Next Steps

- **Blocked by this ADR:** `#2666` (Tooling & Coexistence Build) and `#2667` (Shared Components & Hooks) cannot start until this ADR is reviewed and merged.
- **Parallel work:** `#2665` (Port Cypress E2E to Playwright against Vue) can proceed in parallel with ADR review (coordinating with `#2641`'s `e2e/` changes) and must complete before `#2687` merges.
- **Cleanup:** Once `#2687`, `#2668`, `#2669`, `#2688`, `#2670`, `#2671`, and `#2672` (CI/CD & deployment verification) are complete, `#2673` removes all Vue, `@carbon/web-components`, and Cypress packages, configs, and scripts, and updates `frontend/README.md`.

---

## 11. Implementation record for `#2666`

What `#2666` built, and the results of the checks this ADR left to it.

### Coexistence build
- **Entry:** `src/main.ts` reads the path ownership table (`src/react/routing/ownership.ts`) and loads either `src/mainVue.ts` (the former `main.ts`) or `src/react/main.tsx` with a dynamic `import()`. The table lists all 17 routes and the aliases of `src/routes.ts`, with the task that moves each one, and a unit test fails when `routes.ts` has a path the table does not list. Every path is still owned by Vue.
- **Hand-off:** `vue-router` calls `handOffIfNeeded` before every navigation, so a path owned by React loads as a whole new document. Checked in a browser: the document is replaced, the query string and hash are kept, and only one framework is downloaded.
- **Stale chunks:** after a deployment, a cached `index.html` can point at chunks that are gone, and Caddy answers such a request with `200 text/html` (`try_files`). Vite reports it with `vite:preloadError`, for the framework chunk and for lazy route chunks alike. The page reloads once. If the next start fails too, `src/main.ts` replaces `#app` with a plain "could not be loaded" message and a reload link (no inline style, which the CSP would block), so the page is neither blank nor looping.
  - The reload flag is only cleared once the app is mounted. `src/mainVue.ts` and `src/react/main.tsx` export a `ready` promise that settles after the first navigation; `vue-router` rejects `isReady()` when the first route's chunk fails. Clearing the flag as soon as the framework chunk was imported would let a missing `FormStaffProcessingPage` chunk reload forever. The React router (`#2686`) must keep this contract.
  - The listener must not cancel the event: a cancelled event makes the `import()` resolve, which also looped forever in a browser. Unit tests model both cases.
- **Trying it:** `/_react-smoke` exists only in builds made with `VITE_REACT_SMOKE=true`. It is not reachable in the production image.
- **Layout:** `src/react/` with the `@react/` alias, and `tests/unittests/react/`, as decided above. `tsconfig.react.json` checks it strictly, and the Vue TypeScript projects skip `*.tsx`.

### CSP and `setenv.sh`
- `ENTRY_CHKSM` and `DATA_CHKSM` are removed from the `Caddyfile`, and `setenv.sh` is deleted. They hashed external scripts that have no `integrity` attribute, so a browser never applies them, and `setenv.sh` printed hexadecimal digests, which are not valid CSP hash sources. A browser run against the real `caddy:2.11.9-alpine` image behaves the same with and without them.
- The hash `sha256-Qs6++yhv…` stays: it covers the inline script of `index.html` (`window.global = window`), so that script must not change by a single byte, line endings included.
- Not related to this change and still open: the Vue pages log two `Applying inline style violates … 'default-src'` errors in production, because the CSP has no `style-src` and Carbon web components set inline styles. They are identical on `main`, and the React page logs none.

### Carbon styles
- `@carbon/react` 1.121.0 needs `@carbon/styles` 1.120.0, as the ADR says. The compiled stylesheet of the app grows from 748,036 to 1,279,150 bytes (81,860 to 122,910 gzip) because `@use "@carbon/styles"` now includes components the app does not use (for example `condition-builder`, `tearsheet`, `ai-label`). The app's own theme tokens do not change: the 22 token values that differ are Carbon's built-in `.cds--g10` and `.cds--white` class themes. Of the rules that touch the 17 `cds--` classes the Vue code uses, 240 are identical and 23 differ in small ways (for example `.cds--list-box` takes its height from a layout token instead of `2.5rem`). `^1.67.0` already allowed this version on the next lock file refresh.
- The final size target in section 8 cannot be met with this stylesheet. `#2672` has to include only the Carbon components the React pages use, once the list is known.
- The Vue pages still need the visual comparison against the `#2665` baseline.

### Size budget (`bundle-budget.json`, checked by `npm run build`)

| | JS raw | JS gzip | CSS raw | CSS gzip |
| --- | --- | --- | --- | --- |
| Vue-only baseline (`main`, before this change) | 3,526,981 | 544,530 | 748,036 | 81,860 |
| Vue page, largest first load | 3,540,520 | 549,370 | 1,279,150 | 122,910 |
| React page, largest first load | 294,950 | 92,380 | 1,273,590 | 121,510 |
| Whole build | 3,812,570 | 632,340 | 1,279,280 | 123,030 |

A largest first load is the entry, the framework and the heaviest lazy route chunk it can open first; for Vue that is `FormStaffProcessingPage` (`/client-submitted/:submissionId`). On `main`, the same measure is the baseline row, since its build had one entry chunk and that one lazy chunk. A Vue page's JavaScript grows by 0.4% raw and 0.9% gzip, mostly the 5.7 kB dispatcher entry. Limits are the measured size plus 3%. The sizes above are from `npm run build` on Windows; the Linux image build differs by under 1 kB.

### Versions and decisions
- **TypeScript 6.0.2 works with the TanStack packages.** A strict sample using `@tanstack/react-router` 1.170.46, `@tanstack/react-query` 5.108.4, `@tanstack/react-form` 1.33.6, `zod` 4.6.7, `axios` and `@carbon/react` type-checks with 0 errors under the project's `skipLibCheck: true`. Without it there are 138 errors, all in Carbon and react-aria typings (missing `prop-types` declarations and the `Intl` lib), none in TanStack, zod or axios. The ADR keeps `~6.0.2`.
- **Stylelint 17.16.0 instead of 18.1.0.** Stylelint 18 needs Node `^22.22.2`, and the CI job runs Node 22.18.0. `stylelint-config-recommended-scss` is 17.0.1 to match.
- **Prettier `endOfLine: 'auto'` for the React code**, not `lf` as in `nr-waste-plus`: the Windows working tree has CRLF (`core.autocrlf`) and git stores LF.
- **Packages added later.** `@tanstack/react-router`, `@tanstack/router-plugin`, `@tanstack/react-query` (`#2686`), `@tanstack/react-form` and `zod` (`#2667`), and Playwright and `axe-playwright` (`#2665`) are installed by the task that first uses them. `@tanstack/eslint-plugin-query` is already here, with its rules on.
- **Checks.** `npm run lint` and `npm run typecheck` already fail on `main` (303 ESLint errors, 647 + 152 TypeScript errors, none in React). They are unchanged. The React code has its own gates, `lint:react` and `typecheck:react`, which pass, and CI runs them.