# Pending Gherkin conversions

Gherkin ports of the frontend Cypress E2E specs (`frontend/cypress/e2e/**`).
They are kept outside `features/` because their step definitions are not
implemented yet (`bddgen` fails on undefined steps). Scenario counts match the
Cypress `it()` counts; never drop scenarios when finishing them.

To activate one: implement its steps under `e2e/steps/`, then move it to
`e2e/features/`.

Activated (moved to `features/`, all Cypress `it()`s passing locally):
`unauthorized-access.feature` (7), `form-bceid.feature` (6),
`form-bcsc.feature` (7), `form-staff-page-submission.feature` (3).

Route stubs for `/api/**` live in `playwright/helpers/api-mocks.ts` (presets
mirror the Cypress `cy.intercept` lists; unstubbed calls get an empty 200).

| Feature | Source spec | Status |
| --- | --- | --- |
| `search.feature` | `SearchPage.cy.ts` (35 effective tests) | steps in `steps/search.steps.ts`; 33 pass locally, 2 advanced-search scenarios fail at the `#userId`/`#clientIdType` multi-select helpers (see batch notes) |
| `submission-review.feature` | `SubmissionReviewPage.cy.ts` | steps missing |
| `form-staff-page.feature` | `FormStaffPage.cy.ts` | scaffold only (20 scenarios) |
| `form-staff-page-fuzzy.feature` | `FormStaffPageFuzzy.cy.ts` | scaffold only (54 scenarios) |
| `bc-registered-client-information.feature` | `BcRegisteredClientInformationWizardStep.cy.ts` | scaffold only (15 scenarios) |
| `client-details-page.feature` | `ClientDetailsPage.cy.ts` | scaffold only (116 scenarios) |
