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

## Writing a feature file

Add a `.feature` file under `features/`. `bddgen` compiles every
`features/**/*.feature` into `.features-gen/` (git-ignored) and Playwright runs the
result, so a new file needs no registration anywhere.

Feature files are the community-facing part of this suite: anyone can propose a
journey by opening an issue with the **User provided automated tests** template and
the `gherkin` label, and [`.github/workflows/issue-gherkin.yml`](../.github/workflows/issue-gherkin.yml)
opens a PR containing `features/upt_<issue-number>.feature`.

Indent one level below the keyword it belongs to, keep keywords uppercase, and
quote every value:

```gherkin
Feature: Client search
  As a staff user I search for a client to review it

  @loginAsEditor
  Scenario: Search from the landing page
    When I open the client search page
    Then I type "James" in the search box
    And I press Enter in the search box
    Then I can read "Baxter"
```

A step with no implementation makes the scenario fail. That is the expected
behaviour for a brand-new instruction: the developer adds the step to `steps/`
before the scenario can pass.

## Step reference

Every instruction below is implemented in `steps/` and is case sensitive. Values
are the `{string}` arguments. A trailing `for the <group>` argument scopes the step
to a location or contact block (for example `for the "Primary contact"`).

### Navigation and text

| Step | Effect |
| --- | --- |
| `I visit {string}` | Navigates to the given path, waiting for the app to settle. |
| `I can read {string}` | Asserts the text is visible. |
| `I cannot see {string}` | Asserts the text is absent. |
| `I wait for the text {string} to appear` | Waits up to the expect timeout for the text. |
| `I wait for the text {string} to appear after {string}` | Same assertion. The second value is descriptive only; the wait is on the first text. |
| `I am a {string} user` | Documents the persona. No action: the login comes from the `@loginAs*` tag. |
| `I should see {string} visible` | Asserts a CSS selector is visible. |
| `I should see {string} contain {string}` | Asserts a CSS selector contains text. |
| `element {string} should exist` | Asserts a CSS selector is attached. |
| `element {string} should not exist` | Asserts a CSS selector is absent. |

### Buttons

| Step | Effect |
| --- | --- |
| `I click on the {string} button` | Clicks the button named by its label. |
| `I click on next` | Clicks the wizard next button. |
| `I submit` | Clicks the wizard submit button. |

### Text inputs

| Step | Effect |
| --- | --- |
| `I type {string} into the {string} form input` | Appends a value to a field. |
| `I type {string} into the {string} form input for the {string}` | Same, inside a group. |
| `I replace the {string} with {string} form input` | Clears the field, then types. |
| `I replace the {string} with {string} form input for the {string}` | Same, inside a group. |
| `I clear the {string} form input` | Empties the field. |

### Text areas

| Step | Effect |
| --- | --- |
| `I type {string} into the {string} form input area` | Appends to a textarea. |
| `I type {string} into the {string} form input area for the {string}` | Same, inside a group. |
| `I clear the {string} form input area` | Empties the textarea. |

### Dropdowns and multiselects

| Step | Effect |
| --- | --- |
| `I select {string} from the {string} form input` | Picks an option from a dropdown. |
| `I select {string} from the {string} form input for the {string}` | Same, inside a group. |
| `I select {string} from the {string} multiselect` | Picks an option from a multiselect. |
| `I select {string} from the {string} multiselect for the {string}` | Same, inside a group. |

### Autocompletes

| Step | Effect |
| --- | --- |
| `I type {string} and select {string} from the {string} form autocomplete` | Types the first value, picks the option matching the second. |
| `I type {string} and select {string} from the {string} form autocomplete for the {string}` | Same, inside a group. |
| `I select {string} from the {string} form autocomplete using the keyboard` | Chooses an option with arrow keys and Enter, for lists that need real key events. |

### Radio and checkbox

| Step | Effect |
| --- | --- |
| `I mark {string} on the {string} {string} input` | Marks a value. The last argument is `radio` or `checkbox`. |

### Groups

| Step | Effect |
| --- | --- |
| `I add a new location called {string}` | Adds a location block with that name. |
| `I add a new contact called {string}` | Adds a contact block with that name. |

### Notifications

| Step | Effect |
| --- | --- |
| `I should see the {string} message {string} on the {string}` | Asserts a notification. The first value is `error` or `warning`; the last is `top`, `bottom`, `form` or a group name. |
| `The field {string} should have the {string} message {string}` | Asserts a field-level message. The second value is `error` or `warning`. |

### Wizard

| Step | Effect |
| --- | --- |
| `I select district {string}` | Opens the district dropdown and picks a value. |
| `I fill {string} with {string}` | Fills an element by CSS selector. Prefer a labelled step for form fields. |
| `I click the wizard submit button` | Clicks the submit control. |
| `the wizard submit button should be enabled` | Asserts the submit control is enabled. |
| `the wizard submit button should be disabled` | Asserts the submit control is disabled. |

### BCeID business journey

| Step | Effect |
| --- | --- |
| `I search business name {string}` | Types a business name and opens the lookup. |
| `I select business {string}` | Chooses the matching registry result. |
| `I fill birthdate {string} {string} {string}` | Fills year, month and day. |
| `the wizard steps should be arranged {word}` | Asserts the progress indicator order, for example `horizontally`. |
| `I skip this scenario when a known BCeID data blocker is present` | Ends the scenario when the environment already has a submission in progress or the client exists. |

### Search page

| Step | Effect |
| --- | --- |
| `I open the client search page` | Loads the search route. |
| `I type {string} in the search box` | Appends to the search box, keeping the caret at the end. |
| `I replace the search box with {string}` | Clears the search box, then types. |
| `I press Enter in the search box` | Sends Enter. |
| `I click the Search button` | Clicks `#search-button`. |
| `I click autocomplete result {string}` | Clicks a suggestion by client number. |
| `I select autocomplete result {string} with keyboard` | Selects a suggestion with arrow keys and Enter. |
| `the search box should have value {string}` | Asserts the search box value. |
| `I click table result {string}` | Opens a result row by client number. |
| `the table row link for {string} should overlay the row` | Asserts the whole-row link is present. |
| `I open advanced search` | Opens the advanced search panel (`#open-advanced-search-button`). |
| `I click advanced search` | Clicks the advanced search button (`#search-advanced-btn`). |
| `I fill advanced search filters` | Fills the filter fields with sample values. |
| `I should see the search error {string}` | Asserts a search error message. |
| `I go back` | Browser back. |

### Session

| Step | Effect |
| --- | --- |
| `I should be logged in` | Asserts the logout control is visible. |
| `I log out` | Signs out through the UI. |
| `I should be logged out` | Asserts no session remains. |

### Styling

Font values match as a case-insensitive prefix, so `"Arial"` also matches
`"Arial, sans-serif"`. The scope argument accepts `form`, `top` and `bottom`, or any
CSS selector.

| Step | Effect |
| --- | --- |
| `The {string} component is using the font {string}` | Asserts `font-family` on a field's host. |
| `The {string} component is using the font {string} for the {string}` | Same, inside a group. |
| `The {string} has weight {string}` | Asserts `font-weight` on the text anywhere on the page. |
| `The {string} has weight {string} inside the {string}` | Same, within a scope. |
| `The {string} size is {string}` | Asserts `font-size` on the text anywhere on the page. |
| `The {string} size is {string} inside the {string}` | Same, within a scope. |

## Data tables

`I fill the form as follows` takes a table of `Field name`, `Value` and `Type`, and
is the shortest way to describe a whole form:

```gherkin
  Then I select "Individual" from the "Client type" form input
  And I fill the form as follows
    | Field name | Value                     | Type   |
    | First name | James                     | text   |
    | Last name  | Baxter                    | text   |
    | Year       | 1990                      | text   |
    | ID type    | Canadian driver's licence | select |
    | ID number  | 4417845                   | text   |
```

`Type` selects how the value is entered. Accepted values are `text`,
`textreplace`, `select`, `autocomplete` and `multiselect`; an unrecognised value is
ignored, so the row types nothing.

Use the group variants to fill one block at a time, after creating it:

```gherkin
  When I add a new location called "Home"
  Then I fill the "Home" address with the following
    | Field name                | Value           | Type         |
    | Street address or PO box  | 2975 Jutland Rd | autocomplete |
    | City                      | Victoria        | text         |
```

`I fill the {string} information with the following` is the contact equivalent, and
`Primary location` / `Primary contact` address the first block of each kind.

## Login annotations

Real credentials are never written in a feature file. Tag the scenario and the
fixture signs that kind in, restoring a cached SSO session when one is valid:

| Tag | Kind |
| --- | --- |
| `@loginAsEditor` | Staff editor (IDIR) |
| `@loginAsAdmin` | Staff admin (IDIR) |
| `@loginAsViewer` | Staff viewer (IDIR) |
| `@loginAsBCeID` | BCeID business user |
| `@loginAsBCSC` | BC Services Card user |

`@sso` marks a scenario that drives the identity provider page directly. Local runs
(`BASE_URL` on `localhost`) skip `@sso` and every `@loginAs*` scenario, because
there is no IdP to drive and no credentials to use.

## Running locally

```sh
cd e2e
npm ci
npx playwright install --with-deps chromium
cp .env.example .env      # then fill in the credentials you have
BASE_URL=http://localhost:3000 npm run pw:test
```

`npm run pw:ui` opens the Playwright interface for one scenario while you write it,
and `npm run pw:report` shows the last HTML report. `npm run pw:typecheck` checks
the TypeScript, and `npm run test:reporters` runs the node tests for the reporters
and locator helpers. Against a deployed `BASE_URL`, read
[Deployed route rate limiting](#deployed-route-rate-limiting) first.
