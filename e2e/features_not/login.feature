Feature: SSO login and logout (deployed instance)

  Real login through BC Gov SSO for each provider. The login and logout are
  handled by the @loginAs* Before/After hooks in steps/hooks.steps.ts; no
  credentials appear in this file.

  @loginAsEditor
  Scenario: IDIR user logs in via SSO with MFA
    Then I should be logged in
    When I log out
    Then I should be logged out

  @loginAsBCeID
  Scenario: BCeID user logs in via SSO
    Then I should be logged in
    When I log out
    Then I should be logged out

  @loginAsBCSC
  Scenario: BCSC user logs in via SSO with the test username and password
    Then I should be logged in
    When I log out
    Then I should be logged out
