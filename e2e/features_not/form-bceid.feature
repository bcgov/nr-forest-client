Feature: BCeID Form

  # Ported from frontend/cypress/e2e/pages/FormBCeIDPage.cy.ts

  Background:
    Given API mocks for "BCeID form" are configured

  Scenario: Renders the landing component
    When I navigate to "/"
    Then I should see "#landing-title" contain "Forests Client Management System"
    And I should see "#landing-subtitle" contain "Create and manage client accounts"

  Scenario: Renders and fills the BCeID form
    Given I am logged in as "BCeID Business" user "uattest@forest.client"
    When I navigate to "/"
    And I wait for "@getValidSubmissionLimit"
    And I wait for "@getDistricts"
    And I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    Then I should see "cds-inline-notification" visible
    When I search business name "Valid Company"
    And I wait for "@searchCompany"
    And I select business "XX9016140"
    And I wait for "@selectCompany"
    Then I should see "#birthdate" visible
    When I fill birthdate "2001" "05" "30"
    And I click on next
    And I end the mock session
    Then I should be logged out

  Scenario Outline: Progress indicator displays steps <orientation>ly at viewport <viewportWidth>
    Given I am logged in as "BCeID Business" user "uattest@forest.client"
    And the viewport is <viewportWidth> x 600
    When I navigate to "/"
    Then the wizard steps should be arranged <orientation>

    Examples:
      | viewportWidth | orientation |
      | 400           | vertical    |
      | 671           | vertical    |
      | 672           | horizontal  |
      | 1200          | horizontal  |
