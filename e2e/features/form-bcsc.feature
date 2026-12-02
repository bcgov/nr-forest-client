Feature: BCSC Form

  # Ported from frontend/cypress/e2e/pages/FormBCSCPage.cy.ts

  Background:
    Given API mocks for "BCSC form" are configured
    When I navigate to "/"
    Then I should see "#landing-title" contain "Forests Client Management System"
    And I should see "#landing-subtitle" contain "Create and manage client accounts"
    Given I am logged in as "BCSC" user "uattest@gov.bc.ca" with provider "ca.bc.gov.flnr.fam.dev"
    When I navigate to "/"
    And I wait for "@getDistricts"

  Scenario: Should submit the form with the required information
    When I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    And I fill "#phoneNumberId" with "2503008326"
    And I click the wizard submit button
    Then I should see "h1" contain "Application submitted!"

  Scenario: Should disable the Submit button after it's clicked
    When I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    And I fill "#phoneNumberId" with "2503008326"
    And I click the wizard submit button
    Then the wizard submit button should be disabled

  Scenario: Should disable the Submit button after clicked, then re-enable it after the failure
    Given BCSC submission will fail
    When I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    And I fill "#phoneNumberId" with "4004004000"
    And I click the wizard submit button
    Then the wizard submit button should be disabled
    When I wait for "@submitForm"
    Then the wizard submit button should be enabled

  Scenario: Should add a new contact
    When I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    And I fill "#phoneNumberId" with "2503008326"
    And I add a new BCSC contact with first name "James" last name "McCloud" email "jmccloud@starfox.aa" phone "2773008326"
    And I click the wizard submit button
    Then I should see "h1" contain "Application submitted!"

  Scenario: Should add a new contact, then remove it
    When I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    And I fill "#phoneNumberId" with "2503008326"
    And I add a new BCSC contact with first name "James" last name "McCloud" email "jmccloud@starfox.aa" phone "2773008326"
    And I delete contact "1" and confirm
    And I click the wizard submit button
    Then I should see "h1" contain "Application submitted!"

  Scenario: Removes the intended contact from the DOM when not the last one
    When I add BCSC contact placeholder at index 1 with first name "George"
    And I add BCSC contact placeholder at index 2 with first name "Ringo"
    And I delete contact "1" and confirm
    Then element "#firstName_1" should not exist
    And element "#firstName_2" should exist

  Scenario: Can submit the form regardless of the deleted contact being invalid
    When I add BCSC contact placeholder at index 1 with first name "George"
    And I add BCSC contact placeholder at index 2 with first name "Ringo"
    And I delete contact "1" and confirm
    And I select district "DCC - Cariboo-Chilcotin Natural Resource District"
    And I fill "#phoneNumberId" with "2503008326"
    And I fill BCSC contact "2" details with last name "McCloud" email "jmccloud@starfox.aa" phone "2773008326"
    Then the wizard submit button should be enabled
