Feature: Landing page (frontend)

  # Ported from frontend/cypress/e2e/pages/LandingPage.cy.ts

  Scenario: Hides dev buttons if their feature flags are disabled
    Given feature flags are set to:
      | flag | value |
    When I navigate to "/"
    Then I should see 1 "cds-button" element
    And I should see button "Log in with IDIR"

  Scenario: Displays the dev buttons if their feature flags are enabled
    Given feature flags are set to:
      | flag          | value |
      | BCEID_LOGIN   | true  |
      | BCSC_LOGIN    | true  |
      | ROLE_LOGIN    | true  |
    When I navigate to "/"
    Then I should see 4 "cds-button" elements

  Scenario: Shows landing page with login options
    When I navigate to "/"
    Then I can read "Forests Client Management System"
    And I can read "Create and manage client accounts"
    And I should see button "Log in with IDIR"
