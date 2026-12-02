Feature: Unauthorized access scenarios

  # Ported from frontend/cypress/e2e/unauthorizedAccess.cy.ts

  Background:
    Given API mocks are configured

  Scenario: Viewer trying to access an Editor-only route sees unauthorized banner
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "CLIENT_VIEWER"
    When I navigate to "/new-client-staff"
    Then I should see an actionable notification "You are not authorized to access this system or page"
    And the screen element "#screen" should have class "idir-content"
    And the current path should be "/new-client-staff"
    And I should not see text "Create client"

  Scenario: Viewer trying to access a BCeID-only route is redirected to Search
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "CLIENT_VIEWER"
    When I navigate to "/new-client"
    Then I should see text "Search"
    And the current path should be "/search"

  Scenario Outline: IDIR user with no or unknown role is redirected to Unauthorized
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "<roles>"
    When I navigate to "/search"
    Then the current path should be "/unauthorized"
    And I should see an actionable notification "You are not authorized to access this system or page"
    And the screen element "#screen" should have class "no-menu-content"

    Examples:
      | roles   |
      |         |
      | unknown |

  Scenario Outline: IDIR user with no or unknown role accessing BCeID route is redirected to Unauthorized
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "<roles>"
    When I navigate to "/new-client"
    Then the current path should be "/unauthorized"
    And I should see an actionable notification "You are not authorized to access this system or page"
    And the screen element "#screen" should have class "no-menu-content"

    Examples:
      | roles   |
      |         |
      | unknown |

  Scenario: BCeID user accessing an IDIR-only route is redirected to New client application
    Given I am logged in as "BCeID Business" user "uattest@forest.client"
    When I navigate to "/search"
    Then I should see text "New client application"
    And the current path should be "/new-client"
