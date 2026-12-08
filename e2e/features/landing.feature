Feature: Check application login

  This validate the possibility of login with any kind of provider

  Scenario: Try to log with BCeID
    Given I visit "/landing"
    Then I can read "Client Management System"
    Then I cannot see "Log in with BCeID"
    Then I can read "Log in with IDIR"
    Then I visit "/landing?fd_to=&ref=external"
    Then I can read "Log in with"

  # Real BC Services Card SSO page: needs the deployed SSO (see e2e/README.md).
  @sso
  Scenario: Try to log with BCSC
    Given I visit "/landing"
    Then I can read "Client Management System"
    Then I cannot see "Log in with BC Services Card"
    Then I can read "Log in with IDIR"
    Then I visit "/landing?fd_to=&ref=individual"
    # SSO migration: ref=individual now redirects straight to BC Services Card (kc_idp_hint),
    # replacing the Cognito hosted-UI texts "Continue with" / "BC Services Card app".
    Then I wait for the text "BC Services Card Login" to appear
    Then I wait for the text "Test with username and password" to appear

  Scenario: Try to log with IDIR
    Given I visit "/landing"
    Then I can read "Client Management System"
    And I click on the "Log in with IDIR" button
    Then I can read "Log in with IDIR"
