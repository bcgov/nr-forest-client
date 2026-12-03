Feature: Client search page

  # Ported from frontend/cypress/e2e/pages/SearchPage.cy.ts (35 effective tests:
  # 33 it() blocks, one of which runs for three inputs).

  Background:
    Given API mocks for "client search" are configured
    And I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "CLIENT_VIEWER"
    And the viewport is 1920 x 1080
    When I open the client search page

  # a valid value drives the predictive search

    Scenario: Typing a valid value calls the predictive search with the entered keywords
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      And the "predictiveSearch" API should have been called with keyword "car"

    Scenario: Typing a valid value displays the autocomplete results
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      And autocomplete results should match the last "predictiveSearch" response

    Scenario: Typing more characters makes another predictive call with the updated keywords
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      And autocomplete results should match the last "predictiveSearch" response
      When I type "d" in the search box
      Then the "predictiveSearch" API should have been called 2 times
      And the "predictiveSearch" API should have been called with keyword "card"

    Scenario: Typing more characters updates the autocomplete results
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      And autocomplete results should match the last "predictiveSearch" response
      When I type "d" in the search box
      Then the "predictiveSearch" API should have been called 2 times
      And autocomplete results should match the last "predictiveSearch" response

    Scenario: Clicking an autocomplete result navigates to the client details
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      When I click autocomplete result "00054076"
      Then the current path should be "/clients/details/00054076"

    Scenario: Selecting an autocomplete result with the keyboard navigates to the client details
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      When I select autocomplete result "00054076" with keyboard
      Then the current path should be "/clients/details/00054076"

    Scenario: Going back after keyboard selection keeps the search value
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      When I select autocomplete result "00054076" with keyboard
      Then the current path should be "/clients/details/00054076"
      When I go back
      Then the search box should have value "car"

    Scenario: Going back after keyboard selection keeps the autocomplete results
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      When I select autocomplete result "00054076" with keyboard
      Then the current path should be "/clients/details/00054076"
      When I go back
      Then autocomplete results should match the last "predictiveSearch" response

  # the Search button and Enter run the basic search

    Scenario: Clicking Search makes one basic search API call with the entered keywords
      When I type "car" in the search box
      Then the "predictiveSearch" API should have been called 1 time
      When I click the Search button
      Then the "basicSearch" API should have been called with keyword "car" and page "0"
      And the "basicSearch" API should have been called 1 time after the debounce

    Scenario: Clicking Search displays the results in the table
      When I type "car" in the search box
      And I click the Search button
      Then table results should match the last "basicSearch" response

    Scenario: The table row link is positioned exactly over the table row
      When I type "car" in the search box
      And I click the Search button
      Then table results should match the last "basicSearch" response
      And the table row link for "00191086" should overlay the row

    Scenario: Clicking a table result navigates to the client details
      When I type "car" in the search box
      And I click the Search button
      Then table results should match the last "basicSearch" response
      When I click table result "00191086"
      Then the current path should be "/clients/details/00191086"

    Scenario: Going back after clicking a table result keeps the search value
      When I type "car" in the search box
      And I click the Search button
      Then table results should match the last "basicSearch" response
      When I click table result "00191086"
      Then the current path should be "/clients/details/00191086"
      When I go back
      Then the search box should have value "car"

    Scenario: Going back after clicking a table result keeps the table results
      When I type "car" in the search box
      And I click the Search button
      Then table results should match the last "basicSearch" response
      When I click table result "00191086"
      Then the current path should be "/clients/details/00191086"
      When I go back
      Then table results should match the last "basicSearch" response

    Scenario: Pressing Enter makes one basic search API call with the entered keywords
      When I type "car" in the search box
      And I press Enter in the search box
      Then the "basicSearch" API should have been called with keyword "car" and page "0"
      And the "basicSearch" API should have been called 1 time after the debounce

  # advanced search posts the filters as CSV

    @slow
    Scenario: Advanced search makes one POST call with the filter values as CSV
      Given the advanced search returns one client
      When I open advanced search
      And I fill advanced search filters
      And I click advanced search
      Then the "advancedSearch" API should have been called 1 time
      And the advanced search POST body should include CSV filter values

    @slow
    Scenario: Advanced search displays the results in the table
      Given the advanced search returns one client
      When I open advanced search
      And I fill advanced search filters
      And I click advanced search
      Then the "advancedSearch" API should have been called 1 time
      And table results should match the last "advancedSearch" response

  # invalid input is rejected before any API call

    Scenario: An invalid search value shows an error message
      When I type "até" in the search box
      Then I should see the search error "The search terms can only contain: A-Z, a-z, 0-9, space or common symbols"

    Scenario: An invalid search value makes no predictive API call
      When I type "até" in the search box
      Then no "predictiveSearch" API call should be made

    Scenario: Clicking Search with an invalid value makes no basic API call
      When I type "até" in the search box
      And I click the Search button
      Then no "basicSearch" API call should be made

    Scenario: Fewer than 3 characters and Enter shows an error and makes no API call
      When I type "12" in the search box
      And I press Enter in the search box
      Then I should see the search error "The search terms must contain at least 3 characters"
      And no "basicSearch" API call should be made

  # keywords are trimmed before the API call

    Scenario: Extra spaces are trimmed before the predictive search call
      When I type " hello world  " in the search box
      Then the "predictiveSearch" API should have been called with keyword "hello world"

    Scenario: Extra spaces are trimmed before the basic search call
      When I type " hello world  " in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called with keyword "hello world" and page "0"

    Scenario: Searching with no keywords still makes the API call
      When I click the Search button
      Then the "basicSearch" API should have been called with keyword "" and page "0"

  # API errors and empty results are reported

    Scenario: An API error displays an error notification
      When I type "error" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And I should see text "Something went wrong"

    Scenario: The error notification is hidden once the API stops returning errors
      When I type "error" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      When I replace the search box with "okay"
      And I click the Search button
      Then the "basicSearch" API should have been called 2 times
      And element "cds-actionable-notification" should not exist

    Scenario: No matching results displays a No results message with the submitted value
      When I type "empty" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And I should see text "No results for “empty”"

    Scenario: The No results message keeps the previously submitted value when typing again
      When I type "empty" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      When I type "other" in the search box
      Then I should see text "No results for “empty”"

  # the No exact match message

    Scenario: Results without an exact match display the No exact match message
      When I type "nation john" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And I should see "#no-exact-match" visible

    Scenario: A number without padding zeros is an exact match
      When I type "191085" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And element "#no-exact-match" should not exist

    Scenario: A partially matching number shows the No exact match message
      When I type "91085" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And I should see "#no-exact-match" visible

    Scenario: Repeated white-space in the input does not show the No exact match message
      When I type "MABELINV  LIMITED" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And element "#no-exact-match" should not exist

    Scenario: Two non-alphanumeric characters in sequence do not show the No exact match message
      When I type "MABELINV, LIMITED" in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And element "#no-exact-match" should not exist

    Scenario: White-space at the start and end of the input does not show the No exact match message
      When I type " MABELINV LIMITED " in the search box
      And I click the Search button
      Then the "basicSearch" API should have been called 1 time
      And element "#no-exact-match" should not exist

    Scenario: Alphanumeric-only empty results do not show the No exact match message
      Given the search API returns fixture "search/no-special-characters.json" for an empty keyword
      When I click the Search button
      Then the "emptySearch" API should have been called 1 time
      And element "#no-exact-match" should not exist
