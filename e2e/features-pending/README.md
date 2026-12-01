# Pending Gherkin conversions

Gherkin ports of the frontend Cypress E2E specs (`frontend/cypress/e2e/**`).
They are kept outside `features/` because their step definitions are not
implemented yet (`bddgen` fails on undefined steps). Scenario counts match the
Cypress `it()` counts; never drop scenarios when finishing them.

To activate one: implement its steps under `e2e/steps/`, then move it to
`e2e/features/`.

| Feature | Source spec | Status |
| --- | --- | --- |
| `landing-page.feature` | `LandingPage.cy.ts` | steps mostly present (`frontend-specs.steps.ts`) |
| `unauthorized-access.feature` | `unauthorizedAccess.cy.ts` | steps mostly present; needs mock API harness |
| `form-bceid.feature`, `form-bcsc.feature` | `FormBCeIDPage.cy.ts`, `FormBCSCPage.cy.ts` | steps missing |
| `form-staff-page-submission.feature` | `FormStaffPageSubmission.cy.ts` | steps missing |
| `search.feature` | `SearchPage.cy.ts` (partial) | steps missing; remaining scenarios to add |
| `submission-review.feature` | `SubmissionReviewPage.cy.ts` | steps missing |
| `form-staff-page.feature` | `FormStaffPage.cy.ts` | scaffold only (20 scenarios) |
| `form-staff-page-fuzzy.feature` | `FormStaffPageFuzzy.cy.ts` | scaffold only (54 scenarios) |
| `bc-registered-client-information.feature` | `BcRegisteredClientInformationWizardStep.cy.ts` | scaffold only (15 scenarios) |
| `client-details-page.feature` | `ClientDetailsPage.cy.ts` | scaffold only (116 scenarios) |
