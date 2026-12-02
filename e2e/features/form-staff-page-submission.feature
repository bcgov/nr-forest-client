Feature: Staff Form Submission

  # Ported from frontend/cypress/e2e/pages/FormStaffPageSubmission.cy.ts

  Background:
    Given API mocks for "staff form submission" are configured
    And the viewport is 1920 x 1080
    When I navigate to "/"
    Then I should see "#landing-title" contain "Forests Client Management System"
    And I should see "#landing-subtitle" contain "Create and manage client accounts"
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "CLIENT_ADMIN"
    When I navigate to "/"
    And I open the staff Create client form

  Scenario: Should be success message
    Given the staff submission responds with "success-message"
    When I fill the staff individual client form with default data
    And I proceed through staff locations and contacts to review
    And I submit the staff form
    Then I should see "h1" contain "New client 00123456 has been created!"

  Scenario: Should be timeout message
    Given the staff submission responds with "timeout-message"
    When I fill the staff individual client form with default data
    And I proceed through staff locations and contacts to review
    And I fill staff review notes with "error"
    And I submit the staff form
    Then I should see "h1" contain "This submission is being processed"
    And I should see submission timeout email for the contact
    And I should see submission link "/submissions/4444"

  Scenario: Should be validation error message
    Given the staff submission responds with "validation-error-message"
    When I fill the staff individual client form with passport data
    And I proceed through staff locations and contacts to review
    And I submit the staff form
    Then I should see an error notification containing "Your application could not be submitted:"
