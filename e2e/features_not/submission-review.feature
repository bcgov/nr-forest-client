Feature: Submission Review Page

  # Ported from frontend/cypress/e2e/pages/SubmissionReviewPage.cy.ts
  # 19 effective tests: 1 duplicated + 6 fixture cases + 1 staff-pending refresh
  # + 1 BCEID_MULTI_ADDRESS absence + 8 approve/reject outcomes + 2 birthdate.

  Background:
    Given API mocks for "submission review" are configured
    And the viewport is 1920 x 1080
    When I navigate to "/submissions"
    Then I should see "#landing-title" contain "Forests Client Management System"
    And I should see "#landing-subtitle" contain "Create and manage client accounts"
    Given I am logged in as "IDIR" user "uattest@gov.bc.ca" with roles "CLIENT_VIEWER,CLIENT_EDITOR,CLIENT_ADMIN,CLIENT_SUSPEND"
    When I navigate to "/submissions"
    Then I can read "Submission"
    And I should see "h1" contain "Submissions"
    And I should see ".body-compact-01" contain "Check and manage client submissions"
    And I wait for "@loadSubmissions"

  # 1. Duplicated/pending submission: notification and approval blocked

  Scenario: Should show notification and prevent approval
    Given the submission review loads fixture "test-case-review-duplicated.json"
    When I open the submission review
    Then the submission status should be "New"
    And I should see "cds-inline-notification" contain "Let the applicant know their number and reject this submission"
    And the "Approve submission" action button should be disabled

  # 2-7. Fixture-driven cases (6 tests)

  Scenario Outline: Should check for <name>
    Given the submission review loads fixture "<fixture>"
    When I open the submission review
    Then the submission status should be "<status>"
    And the submission review should match the "<name>" case

    Examples:
      | name                                     | fixture                                  | status   |
      | Auto Approved Corporation                | test-case-review-auto-approved.json      | Approved |
      | Review one match - good standing         | test-case-review-goodstanding.json       | New      |
      | Review one match - incorporation name    | test-case-review-incorporationName.json  | New      |
      | Review one match - registration number   | test-case-review-registrationNumber.json | New      |
      | Review one match - contact               | test-case-review-contact.json            | New      |
      | Review multiple matches                  | test-case-review-all.json                | New      |

  # 8. Staff-pending refresh (bounded polling, no 10s sleep)

  Scenario: Should show notification and refresh if staff submitted is pending
    Given the staff-pending submission review is configured
    When I navigate to "/submissions/4444"
    Then the submission status should be "Approved"
    And I should see "cds-actionable-notification" contain "It may take a few minutes. Once completed, the client number will display in the “Client summary” section below."
    When the staff-pending submission becomes completed
    Then the client number should be refreshed to "00140791"
    And element "cds-actionable-notification" should not exist
    And I should see ".grouping-10 > :nth-child(2) > .title-group-01 > .label-02" contain "Client number"
    And I should see ".grouping-10 > :nth-child(2) > .body-compact-01" contain "00140791"

  # 9. BCEID_MULTI_ADDRESS disabled

  Scenario: should not render 'Associated location' information
    Given the submission review loads fixture "test-case-review-goodstanding.json"
    When I open the submission review
    Then the submission status should be "New"
    And I cannot see "Associated location"

  # 10-17. Approve/reject outcomes (8 tests: 2 actions x 4 outcomes)

  Scenario Outline: <action> submission by returning <statusCode>
    Given the submission review loads fixture "test-case-review-goodstanding.json"
    And the submission action responds with <statusCode>
    When I open the submission review
    Then the submission status should be "New"
    And I should see "cds-tag > span" contain "New"
    When I click the submission action "<buttonLabel>"
    And I confirm the submission action "<action>" with "<buttonLabel>"
    Then the submission action buttons should be in "<outcome>" state for "<action>"

    Examples:
      | action  | buttonLabel         | statusCode | outcome        |
      | approve | Approve submission  | 200        | submitted-200  |
      | approve | Approve submission  | 400        | reenabled-400  |
      | approve | Approve submission  | 409        | conflict-409   |
      | reject  | Reject submission   | 200        | submitted-200  |
      | reject  | Reject submission   | 400        | reenabled-400  |
      | reject  | Reject submission   | 409        | conflict-409   |

  Scenario Outline: <action> submission shows conflict message by returning 409
    Given the submission review loads fixture "test-case-review-goodstanding.json"
    And the submission action responds with 409
    When I open the submission review
    Then the submission status should be "New"
    When I click the submission action "<buttonLabel>"
    And I confirm the submission action "<action>" with "<buttonLabel>"
    Then I should see the submission conflict message

    Examples:
      | action  | buttonLabel         |
      | approve | Approve submission  |
      | reject  | Reject submission   |

  # 18-19. Birthdate display

  Scenario: displays the birthdate when clientType is Individual
    Given the submission review loads fixture "test-case-review-staff-pending.json"
    When I open the submission review
    Then the client summary should show client type "Individual" and birthdate

  Scenario: displays the birthdate when clientType is Registered sole proprietorship
    Given the submission review loads fixture "test-case-review-rsp.json"
    When I open the submission review
    Then the client summary should show client type "Registered sole proprietorship" and birthdate
