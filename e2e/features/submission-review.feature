Feature: Submission Review Page

  # Ported from frontend/cypress/e2e/pages/SubmissionReviewPage.cy.ts

  Background:
    Given I am logged in as "IDIR" reviewer "uattest@gov.bc.ca"

  Scenario: Pending submission of an existing client shows notification and prevents approval
    Given the submission review fixture "test-case-review-duplicated" is loaded
    When I open submission "1d676db1-7b48-4ed3-bdd3-10718bb39c5b" from the submissions list
    Then the submission status should be "New"
    And I should see inline notification containing "Let the applicant know their number and reject this submission"
    And the "Approve submission" button should be disabled

  # Test cases from test-cases-review-submissions.json
  Scenario: Auto Approved Corporation
    Given the submission review fixture "test-case-review-auto-approved.json" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "Approved"
    And I should see subtitle "Check this new client data"
    And I should see inline notification containing "No matching client records or BC Registries standing issues were found. Review the details in the read-only version below."
    And the client number should be "12345678"
    And the submission tag should be "Approved"

  Scenario: Review one match - good standing
    Given the submission review fixture "test-case-review-goodstanding.json" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "New"
    And I should see subtitle "Check and manage this submission for a new client number"
    And I should see inline notification containing "Check this client's standing with"
    And the submission tag should be "New"
    And the "Approve submission" action button should exist
    And the "Reject submission" action button should exist

  Scenario: Review one match - incorporation name
    Given the submission review fixture "test-case-review-incorporationName.json" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "New"
    And I should see inline notification containing "Possible match with existing business name and/or ID - Client number: 00141847"
    And the submission tag should be "New"

  Scenario: Review one match - registration number
    Given the submission review fixture "test-case-review-registrationNumber.json" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "New"
    And I should see inline notification containing "Partial match on registration number - Client number: 00151847"
    And the submission tag should be "New"

  Scenario: Review one match - contact
    Given the submission review fixture "test-case-review-contact.json" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "New"
    And I should see inline notification containing "Matching one or more contacts - Client number: 00161847"
    And the submission tag should be "New"

  Scenario: Review multiple matches
    Given the submission review fixture "test-case-review-all.json" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "New"
    And I should see inline notification containing "Check this client's standing with"
    And I should see inline notification containing "Possible match with existing business name and/or ID - Client number: 00141847"
    And I should see inline notification containing "Partial match on registration number - Client number: 00151847"
    And I should see inline notification containing "Matching one or more contacts - Client number: 00161847"
    And the submission tag should be "New"

  Scenario: Staff submitted pending then completed refreshes client number
    Given a staff-submitted review that transitions from pending to completed
    When I open submission "4444"
    Then I should see inline notification containing "It may take a few minutes. Once completed, the client number will display in the \“Client summary\” section below."
    And after refresh the client number should be "00140791"
    And the pending notification should no longer exist

  Scenario: BCEID_MULTI_ADDRESS disabled does not render Associated location
    Given the submission review fixture "test-case-review-goodstanding" is loaded
    When I open the submission from the submissions list
    Then the submission status should be "New"
    And I should not see text "Associated location"

  Scenario Outline: Approve/reject action returns <statusCode>
    Given the submission review fixture "test-case-review-goodstanding" is loaded
    And the action endpoint returns <statusCode> with delay
    When I open the submission from the submissions list
    And I click action "<action>" with reason "<reason>"
    Then the action outcome for status <statusCode> should be "<outcome>"

    Examples:
      | action  | reason        | statusCode | outcome                |
      | approve |               | 200        | redirects-to-list      |
      | reject  | goodstanding  | 200        | redirects-to-list      |
      | approve |               | 400        | re-enables-buttons     |
      | reject  | goodstanding  | 400        | re-enables-reject-when-reason |
      | approve |               | 409        | keeps-buttons-disabled |
      | reject  | goodstanding  | 409        | shows-conflict-message |

  Scenario: Displays birthdate when clientType is Individual
    Given the submission review fixture "test-case-review-staff-pending" is loaded
    When I open the submission from the submissions list
    Then the client summary should show "Client type" "Individual"
    And the client summary should show "Birthdate"

  Scenario: Displays birthdate when clientType is Registered sole proprietorship
    Given the submission review fixture "test-case-review-rsp" is loaded
    When I open the submission from the submissions list
    Then the client summary should show "Client type" "Registered sole proprietorship"
    And the client summary should show "Birthdate"
