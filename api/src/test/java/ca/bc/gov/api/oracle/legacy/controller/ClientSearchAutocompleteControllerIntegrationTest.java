package ca.bc.gov.api.oracle.legacy.controller;

import static org.assertj.core.api.Assertions.assertThat;

import ca.bc.gov.api.oracle.legacy.AbstractTestContainerIntegrationTest;
import ca.bc.gov.api.oracle.legacy.dto.ClientPublicViewDto;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.slf4j.LoggerFactory;
import org.springframework.test.web.reactive.server.WebTestClient;

@DisplayName("Integration Test | Client Search Autocomplete Contract")
class ClientSearchAutocompleteControllerIntegrationTest
    extends AbstractTestContainerIntegrationTest {

  private static final String PATH = "/api/clients/search/autocomplete";

  private WebTestClient.ResponseSpec autocomplete(String value, Integer page, Integer size) {
    return webTestClient
        .get()
        .uri(builder -> {
          builder.path(PATH).queryParam("value", value);
          if (page != null) {
            builder.queryParam("page", page);
          }
          if (size != null) {
            builder.queryParam("size", size);
          }
          return builder.build();
        })
        .exchange();
  }

  private List<String> autocompleteNumbers(String value, Integer page, Integer size) {
    return autocomplete(value, page, size)
        .expectStatus().isOk()
        .expectBodyList(ClientPublicViewDto.class)
        .returnResult()
        .getResponseBody()
        .stream()
        .map(ClientPublicViewDto::getClientNumber)
        .toList();
  }

  private String autocompleteBody(String value, Integer page, Integer size) {
    return autocomplete(value, page, size)
        .expectStatus()
        .isOk()
        .expectBody(String.class)
        .returnResult()
        .getResponseBody();
  }

  private String invalidRequestBody(String value, Integer page, Integer size) {
    return autocomplete(value, page, size)
        .expectStatus().isBadRequest()
        .expectBody(String.class)
        .returnResult()
        .getResponseBody();
  }

  private static Stream<Arguments> invalidValueCases() {
    return Stream.of(
        Arguments.of("Search value must not be blank", "   ", null, null),
        Arguments.of("Search value must not be blank", "\t", null, null),
        Arguments.of("Search value must be 100 characters or fewer", "a".repeat(101),
            null, null),
        Arguments.of("Search value must be 100 characters or fewer",
            " " + "a".repeat(101) + " ", null, null),
        Arguments.of("Search value must have 10 words or fewer",
            "a b c d e f g h i j k", null, null),
        Arguments.of("Page must be zero or greater", "john", -1, null),
        Arguments.of("Size must be between 1 and 100", "john", null, 0),
        Arguments.of("Size must be between 1 and 100", "john", null, 101),
        Arguments.of("Size must be between 1 and 100", "john", null, -1));
  }

  @ParameterizedTest
  @MethodSource("invalidValueCases")
  @DisplayName("Returns the typed 400 reason without echoing the value")
  void shouldRejectInvalidParametersWithReasonOnly(
      String reason, String value, Integer page, Integer size) {
    String body = invalidRequestBody(value, page, size);

    assertThat(body).isEqualTo(reason);
    assertThat(body).doesNotContain(value);
  }

  @Test
  @DisplayName("Returns 400 for non-numeric page and size parameters")
  void shouldRejectNonNumericPageAndSize() {
    String input = "abc";
    webTestClient
        .get()
        .uri(builder -> builder.path(PATH)
            .queryParam("value", "john")
            .queryParam("page", input)
            .build())
        .exchange()
        .expectStatus().isBadRequest();

    webTestClient
        .get()
        .uri(builder -> builder.path(PATH)
            .queryParam("value", "john")
            .queryParam("size", input)
            .build())
        .exchange()
        .expectStatus().isBadRequest();
  }

  @Test
  @DisplayName("Returns the framework reason when the value parameter is missing")
  void shouldReturnFrameworkReasonForMissingValue() {
    String body = webTestClient
        .get()
        .uri(PATH)
        .exchange()
        .expectStatus().isBadRequest()
        .expectBody(String.class)
        .returnResult()
        .getResponseBody();

    assertThat(body).contains("Required query parameter");
  }

  @Test
  @DisplayName("Accepts the value length and word-count boundaries")
  void shouldAcceptValueBoundaries() {
    assertThat(autocomplete("a".repeat(100), 0, 10).expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "0")
        .expectBody(String.class).returnResult().getResponseBody())
        .isEqualTo("[]");

    assertThat(autocomplete("a b c d e f g h i j", 0, 10).expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "0")
        .expectBody(String.class).returnResult().getResponseBody())
        .isEqualTo("[]");

    assertThat(autocomplete(" " + "a".repeat(100) + " ", 0, 10).expectStatus().isOk())
        .isNotNull();
  }

  @Test
  @DisplayName("Accepts the page and size boundaries")
  void shouldAcceptPageAndSizeBoundaries() {
    assertThat(autocomplete("john", 0, 1).expectStatus().isOk()).isNotNull();
    assertThat(autocomplete("john", 0, 100).expectStatus().isOk()).isNotNull();
    assertThat(autocomplete("john", null, null).expectStatus().isOk()).isNotNull();
  }

  @Test
  @DisplayName("Treats a missing page like page zero")
  void shouldTreatMissingPageAsZero() {
    assertThat(autocompleteNumbers("PGCNTT", null, 3))
        .isEqualTo(autocompleteNumbers("PGCNTT", 0, 3));
  }

  @Test
  @DisplayName("Returns at most ten rows for the default size with the true total")
  void shouldReturnDefaultPageSizeWithTrueTotal() {
    List<String> numbers = autocompleteNumbers("PGCNTT", null, null);

    assertThat(numbers).hasSize(10);
    autocomplete("PGCNTT", null, null)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "12");
  }

  @Test
  @DisplayName("Returns the true total for an empty result")
  void shouldReturnTrueTotalForEmptyResult() {
    autocomplete("ZZEMPTYZQ", 0, 10)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "0")
        .expectBody().json("[]");
  }

  @Test
  @DisplayName("Returns a single page with the total header")
  void shouldReturnSinglePageWithHeader() {
    List<String> numbers = autocompleteNumbers("UWACRF9", 0, 100);

    assertThat(numbers).containsExactly("00000382");
    autocomplete("UWACRF9", 0, 100)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "1");
  }

  @Test
  @DisplayName("Returns one exact page when the count equals the size")
  void shouldReturnExactBoundaryPage() {
    List<String> numbers = autocompleteNumbers("PGCNTT", 0, 12);

    assertThat(numbers).hasSize(12);
    autocomplete("PGCNTT", 0, 12)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "12");
  }

  @Test
  @DisplayName("Returns a last partial page with the total header")
  void shouldReturnLastPartialPage() {
    List<String> numbers = autocompleteNumbers("PGCNTT", 2, 5);

    assertThat(numbers).hasSize(2);
    autocomplete("PGCNTT", 2, 5)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "12");
  }

  @Test
  @DisplayName("Returns every multi-page window with the total header")
  void shouldReturnMultiPageWindows() {
    for (int page = 0; page < 4; page++) {
      List<String> numbers = autocompleteNumbers("PGCNTT", page, 3);

      assertThat(numbers).hasSize(3);
      autocomplete("PGCNTT", page, 3)
          .expectStatus().isOk()
          .expectHeader().valueEquals("X-Total-Count", "12");
    }
  }

  @Test
  @DisplayName("Walks all pages at sizes 1 and 10 without duplicates or gaps")
  void shouldWalkAllPagesWithoutDuplicatesOrGaps() {
    List<String> reference = autocompleteNumbers("PGCNTT", 0, 100);

    assertThat(reference).hasSize(12);

    List<String> singleSteps = new ArrayList<>();
    for (int page = 0; page < 12; page++) {
      singleSteps.addAll(autocompleteNumbers("PGCNTT", page, 1));
    }

    List<String> tenSteps = new ArrayList<>();
    for (int page = 0; page < 2; page++) {
      tenSteps.addAll(autocompleteNumbers("PGCNTT", page, 10));
    }

    assertThat(singleSteps).isEqualTo(reference);
    assertThat(tenSteps).isEqualTo(reference);
    assertThat(singleSteps).doesNotHaveDuplicates();
  }

  @Test
  @DisplayName("Returns an empty page with the true total past the last page")
  void shouldReturnEmptyWithTrueTotalPastTheEnd() {
    autocomplete("PGCNTT", 12, 1)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "12")
        .expectBody().json("[]");

    autocomplete("PGCNTT", 2147483647, 100)
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "12")
        .expectBody().json("[]");
  }

  @Test
  @DisplayName("Returns no false matches for duplicate value parameters")
  void shouldReturnNoFalseMatchesForDuplicateValueParameters() {
    webTestClient
        .get()
        .uri(builder -> builder.path(PATH)
            .queryParam("value", "QZABC", "SMITH")
            .build())
        .exchange()
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "0")
        .expectBody().json("[]");
  }

  @Test
  @DisplayName("Ignores a stray status parameter")
  void shouldIgnoreStrayStatusParameter() {
    List<ClientPublicViewDto> withoutStatus = autocomplete("ZXKWT", null, null)
        .expectStatus().isOk()
        .expectBodyList(ClientPublicViewDto.class)
        .returnResult()
        .getResponseBody();

    List<ClientPublicViewDto> withStatus = webTestClient
        .get()
        .uri(builder -> builder.path(PATH)
            .queryParam("value", "ZXKWT")
            .queryParam("status", "DEC")
            .build())
        .exchange()
        .expectStatus().isOk()
        .expectBodyList(ClientPublicViewDto.class)
        .returnResult()
        .getResponseBody();

    assertThat(withStatus).isEqualTo(withoutStatus);
    assertThat(withStatus)
        .extracting(ClientPublicViewDto::getClientNumber)
        .containsExactly("00000232", "00000231", "00000233", "00000234");
    assertThat(withStatus)
        .extracting(ClientPublicViewDto::getClientStatusCode)
        .containsExactlyInAnyOrder("DAC", "DEC", "REC", "SPN");
  }

  @Test
  @DisplayName("Exposes exactly the public DTO fields with nulls omitted")
  void shouldExposeOnlyPublicDtoFields() throws Exception {
    String emptyFieldRow = autocompleteBody("JONSMIITHX", 0, 10);
    JsonNode node = new ObjectMapper().readTree(emptyFieldRow);

    assertThat(node).hasSize(1);
    assertThat(node.get(0).propertyNames()).containsExactlyInAnyOrder(
        "clientNumber", "clientName", "clientStatusCode", "clientTypeCode");

    String namedRow = autocompleteBody("00000272", 0, 10);
    JsonNode named = new ObjectMapper().readTree(namedRow);

    assertThat(named).hasSize(1);
    assertThat(named.get(0).propertyNames()).containsExactlyInAnyOrder(
        "clientNumber", "clientName", "legalFirstName",
        "clientStatusCode", "clientTypeCode");
  }

  @Test
  @DisplayName("Documents the endpoint in the OpenAPI document")
  void shouldDocumentEndpointInOpenApi() {
    webTestClient
        .get()
        .uri("/v3/api-docs")
        .exchange()
        .expectStatus().isOk()
        .expectBody()
        .jsonPath("$.paths['" + PATH + "'].get").exists()
        .jsonPath("$.paths['" + PATH + "'].get.responses['200']").exists()
        .jsonPath("$.paths['" + PATH + "'].get.responses['400']").exists()
        .jsonPath("$.paths['" + PATH + "'].get.responses['200']"
            + ".headers['X-Total-Count']").exists();
  }

  private List<ILoggingEvent> captureLogEvents(Runnable request) {
    Logger packageLogger =
        (Logger) LoggerFactory.getLogger("ca.bc.gov.api.oracle.legacy");
    ListAppender<ILoggingEvent> appender = new ListAppender<>();
    appender.start();
    packageLogger.addAppender(appender);
    try {
      request.run();
    } finally {
      packageLogger.detachAppender(appender);
      appender.stop();
    }
    List<ILoggingEvent> events = List.copyOf(appender.list);
    // Regression guard for metadata-only error logging: an ERROR event from
    // this endpoint must never carry a throwable.
    assertThat(events)
        .filteredOn(event -> Level.ERROR.equals(event.getLevel()))
        .allSatisfy(event -> assertThat(event.getThrowableProxy()).isNull());
    return events;
  }

  private List<String> formattedMessages(List<ILoggingEvent> events) {
    return events.stream().map(ILoggingEvent::getFormattedMessage).toList();
  }

  @Test
  @DisplayName("Never logs the search value for a successful request with results")
  void shouldNotLogSearchValueOnSuccessWithResults() {
    // JAMES matches fixture 00000271 and V2 base-data rows, so the assertion
    // pins a non-empty response rather than an exact result set.
    List<ILoggingEvent> events = captureLogEvents(() ->
        assertThat(autocompleteNumbers("JAMES", 0, 10)).isNotEmpty());

    List<String> messages = formattedMessages(events);
    assertThat(messages).noneMatch(message -> message.contains("JAMES"));
    assertThat(messages).noneMatch(message -> message.contains("?value="));
  }

  @Test
  @DisplayName("Logs method, path, status, and exception class without the value")
  void shouldLogRequestMetadataWithoutValue() {
    List<ILoggingEvent> events = captureLogEvents(
        () -> autocomplete("CANARYPGZZ2" + "x".repeat(100), 0, 10)
            .expectStatus().isBadRequest());

    List<String> messages = formattedMessages(events);
    assertThat(messages).anyMatch(message ->
        message.contains("GET")
            && message.contains(PATH)
            && message.contains("status=400")
            && message.contains("InvalidSearchParameterException"));
    assertThat(messages).noneMatch(message -> message.contains("CANARYPGZZ2"));
    assertThat(messages).noneMatch(message -> message.contains("?value="));
  }
}
