@sso
Feature: Check application login

  This validate the possibility of login with any kind of provider

  Every scenario below reaches a real identity provider: the IDIR case clicks
  "Log in with IDIR", and the BCeID/BCSC cases load /landing?ref=external and
  /landing?ref=individual, which call ForestClientUserSession.logIn()
  (LandingPage.vue:24 and :28) and start an OIDC sign-in redirect. @sso keeps them
  out of localhost runs, where there is no provider to reach; the exclusion lives in
  playwright.config.ts skipTags.

  Scenario: Try to log with BCeID
    Given I visit "/landing"
    Then I can read "Client Management System"
    Then I cannot see "Log in with BCeID"
    Then I can read "Log in with IDIR"
    Then I visit "/landing?fd_to=&ref=external"
    Then I can read "Log in with"

  Scenario: Try to log with BCSC
    Given I visit "/landing"
    Then I can read "Client Management System"
    Then I cannot see "Log in with BC Services Card"
    Then I can read "Log in with IDIR"
    Then I visit "/landing?fd_to=&ref=individual"
    Then I can read "Continue with"
    Then I can read "BC Services Card app"
    Then I can read "Test with username and password"

  Scenario: Try to log with IDIR
    Given I visit "/landing"
    Then I can read "Client Management System"
    And I click on the "Log in with IDIR" button
    Then I can read "Log in with IDIR"