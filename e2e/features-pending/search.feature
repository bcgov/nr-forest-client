Feature: Client Search Page

  # Ported from frontend/cypress/e2e/pages/SearchPage.cy.ts

  Background:
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "CLIENT_VIEWER"
    And I navigate to the Client search page

  Scenario: Predictive search makes API call with entered keywords
    When I type "car" in the search box
    Then the predictive search API should be called with keyword "car"

  Scenario: Predictive search displays autocomplete results
    When I type "car" in the search box
    Then autocomplete results should be displayed

  Scenario: Typing more characters updates predictive search
    When I type "car" in the search box
    And I type "d" more in the search box
    Then the predictive search API should be called with keyword "card"
    And autocomplete results should be updated

  Scenario: Clicking an autocomplete result navigates to client details
    When I type "car" in the search box
    And I click autocomplete result "00054076"
    Then the current path should be "/clients/details/00054076"

  Scenario: Selecting an autocomplete result with keyboard navigates to client details
    When I type "car" in the search box
    And I select autocomplete result "00054076" with keyboard
    Then the current path should be "/clients/details/00054076"

  Scenario: Back after keyboard autocomplete selection preserves search box and results
    When I type "car" in the search box
    And I select autocomplete result "00054076" with keyboard
    And I go back
    Then the search box should have value "car"
    And autocomplete results should still be displayed

  Scenario: Clicking Search button makes basic search API call
    When I type "car" in the search box
    And I click the Search button
    Then the basic search API should be called with keyword "car" page "0"

  Scenario: Clicking Search button displays table results
    When I type "car" in the search box
    And I click the Search button
    Then table results should be displayed

  Scenario: Table row link overlay is positioned over row
    When I type "car" in the search box
    And I click the Search button
    Then the table row link for "00191086" should overlay the row

  Scenario: Clicking a table result navigates to client details
    When I type "car" in the search box
    And I click the Search button
    And I click table result "00191086"
    Then the current path should be "/clients/details/00191086"

  Scenario: Back after clicking table result preserves search and results
    When I type "car" in the search box
    And I click the Search button
    And I click table result "00191086"
    And I go back
    Then the search box should have value "car"
    And table results should still be displayed

  Scenario: Hitting Enter on search box makes basic search API call
    When I type "car" in the search box
    And I press Enter in the search box
    Then the basic search API should be called with keyword "car" page "0"

  Scenario: Advanced search makes POST API call with CSV filter values
    When I open advanced search
    And I fill advanced search filters
    And I click advanced search
    Then the advanced search POST body should include CSV filter values

  Scenario: Advanced search displays table results
    When I open advanced search
    And I fill advanced search filters
    And I click advanced search
    Then table results should be displayed

  Scenario: Invalid search value shows error and makes no API call
    When I type an invalid value in the search box
    Then I should see a search error message
    And no predictive search API call should be made

  Scenario: Clicking Search with invalid value makes no API call
    When I type an invalid value in the search box
    And I click the Search button
    Then no basic search API call should be made

  Scenario: Less than 3 characters and Enter shows error and makes no API call
    When I type "ca" in the search box
    And I press Enter in the search box
    Then I should see a search error message
    And no basic search API call should be made

  Scenario: Extra spaces are trimmed before predictive search
    When I type "  car  " in the search box
    Then the predictive search API should be called with keyword "car"

  Scenario: Extra spaces are trimmed before basic search
    When I type "  car  " in the search box
    And I click the Search button
    Then the basic search API should be called with keyword "car" page "0"

  Scenario: Search with no keywords makes API call
    When I click the Search button
    Then the basic search API should be called with keyword "" page "0"
