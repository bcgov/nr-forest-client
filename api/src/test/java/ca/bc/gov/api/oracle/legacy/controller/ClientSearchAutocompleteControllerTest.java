package ca.bc.gov.api.oracle.legacy.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import ca.bc.gov.api.oracle.legacy.dto.ClientPublicViewDto;
import ca.bc.gov.api.oracle.legacy.exception.InvalidSearchParameterException;
import ca.bc.gov.api.oracle.legacy.service.ClientSearchService;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpResponse;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

@ExtendWith(MockitoExtension.class)
@DisplayName("Unit Test | Client Search Controller Autocomplete")
class ClientSearchAutocompleteControllerTest {

  @Mock
  private ClientSearchService clientSearchService;

  private ClientSearchController controller;

  @BeforeEach
  void setUp() {
    controller = new ClientSearchController(clientSearchService);
  }

  private void assertRejected(String value, Integer page, Integer size, String reason) {
    assertThatThrownBy(() -> controller.autocompleteClients(
            value, page, size, new MockServerHttpResponse()))
        .isInstanceOf(InvalidSearchParameterException.class)
        .satisfies(error -> assertThat(((InvalidSearchParameterException) error).getReason())
            .isEqualTo(reason));
  }

  @SuppressWarnings("unchecked")
  private List<List<String>> runAndCaptureWords(String... values) {
    ArgumentCaptor<List<String>> captor = ArgumentCaptor.forClass(List.class);
    when(clientSearchService.countAutocomplete(anyList())).thenReturn(Mono.just(0L));

    for (String value : values) {
      StepVerifier.create(controller.autocompleteClients(
              value, 0, 10, new MockServerHttpResponse()))
          .verifyComplete();
    }

    verify(clientSearchService, atLeastOnce()).countAutocomplete(captor.capture());
    return captor.getAllValues();
  }

  @Test
  @DisplayName("Rejects a blank search value with the blank reason")
  void shouldRejectBlankValue() {
    assertRejected("", 0, 10, "Search value must not be blank");
    assertRejected("   ", 0, 10, "Search value must not be blank");
    assertRejected("\t", 0, 10, "Search value must not be blank");
    assertRejected(null, 0, 10, "Search value must not be blank");

    verify(clientSearchService, never()).countAutocomplete(anyList());
  }

  @Test
  @DisplayName("Rejects a value over one hundred code points")
  void shouldRejectValueOverHundredCodePoints() {
    assertRejected("a".repeat(101), 0, 10, "Search value must be 100 characters or fewer");

    verify(clientSearchService, never()).countAutocomplete(anyList());
  }

  @Test
  @DisplayName("Accepts a value of one hundred code points")
  void shouldAcceptValueAtHundredCodePoints() {
    List<List<String>> captured = runAndCaptureWords("a".repeat(100));

    assertThat(captured).hasSize(1);
    assertThat(captured.get(0)).containsExactly("a".repeat(100));
  }

  @Test
  @DisplayName("Counts code points, not UTF-16 units, for emoji values")
  void shouldCountCodePointsForEmojiValues() {
    List<List<String>> captured = runAndCaptureWords("😀".repeat(100));

    assertThat(captured).hasSize(1);
    assertThat(captured.get(0)).hasSize(1);
    assertThat(captured.get(0).get(0)).hasSize(200);

    assertRejected("😀".repeat(101), 0, 10, "Search value must be 100 characters or fewer");
  }

  @Test
  @DisplayName("Rejects a value over ten words and accepts ten words")
  void shouldRejectValueOverTenWords() {
    List<List<String>> captured = runAndCaptureWords("a b c d e f g h i j");

    assertThat(captured.get(0)).hasSize(10);

    assertRejected("a b c d e f g h i j k", 0, 10,
        "Search value must have 10 words or fewer");
  }

  @Test
  @DisplayName("Checks the length limit after trimming")
  void shouldTrimValueBeforeLimits() {
    // 102 code points before trimming: accepted only when the length limit is
    // checked after trimming, while 103 before trimming stays rejected.
    List<List<String>> captured = runAndCaptureWords(" " + "a".repeat(100) + " ");

    assertThat(captured.get(0)).containsExactly("a".repeat(100));

    assertRejected(" " + "a".repeat(101) + " ", 0, 10,
        "Search value must be 100 characters or fewer");
  }

  @Test
  @DisplayName("Splits words on tabs and newlines")
  void shouldSplitOnTabsAndNewlines() {
    List<List<String>> captured = runAndCaptureWords("ab\tcd\nef");

    assertThat(captured.get(0)).containsExactly("ab", "cd", "ef");
  }

  @Test
  @DisplayName("Keeps a non-breaking space inside one word")
  void shouldKeepNonBreakingSpaceInsideWord() {
    List<List<String>> captured = runAndCaptureWords("ab\u00A0cd");

    assertThat(captured.get(0)).containsExactly("ab\u00A0cd");
  }

  @Test
  @DisplayName("Collapses whitespace runs to the same words")
  void shouldCollapseWhitespaceRunsToSameWords() {
    List<List<String>> captured = runAndCaptureWords("  a   b  ", "a b");

    assertThat(captured.get(0)).isEqualTo(captured.get(1));
  }

  @ParameterizedTest
  @ValueSource(strings = {",", ".", ";", ":", "!", "?", "\"", "\u201C", "\u201D"})
  @DisplayName("Splits words on every separator mark")
  void shouldSplitOnEachSeparatorMark(String mark) {
    List<List<String>> captured = runAndCaptureWords("ab" + mark + "cd");

    assertThat(captured.get(0)).containsExactly("ab", "cd");
  }

  @Test
  @DisplayName("Splits repeated separator marks into two words")
  void shouldSplitRepeatedSeparatorMarks() {
    List<List<String>> captured = runAndCaptureWords("Smith,,John");

    assertThat(captured.get(0)).containsExactly("Smith", "John");
  }

  @Test
  @DisplayName("Yields no words and an empty page for a separators-only value")
  void shouldYieldNoWordsForSeparatorsOnlyValue() {
    List<List<String>> captured = runAndCaptureWords("., !");

    assertThat(captured.get(0)).isEmpty();

    MockServerHttpResponse response = new MockServerHttpResponse();
    when(clientSearchService.countAutocomplete(anyList())).thenReturn(Mono.just(0L));

    StepVerifier.create(controller.autocompleteClients("., !", 0, 10, response))
        .verifyComplete();

    assertThat(response.getHeaders().getFirst("X-Total-Count")).isEqualTo("0");
    verify(clientSearchService, never()).searchAutocomplete(anyList(), anyInt(), anyInt());
  }

  @Test
  @DisplayName("Keeps apostrophes, hyphens, and slashes inside one word")
  void shouldKeepApostropheAndHyphenInsideWord() {
    List<List<String>> captured = runAndCaptureWords("O'BRIEN", "O\u2019BRIEN", "SMITH-JOHN", "AB/CD");

    assertThat(captured.get(0)).containsExactly("O'BRIEN");
    assertThat(captured.get(1)).containsExactly("O\u2019BRIEN");
    assertThat(captured.get(2)).containsExactly("SMITH-JOHN");
    assertThat(captured.get(3)).containsExactly("AB/CD");
  }

  @Test
  @DisplayName("Counts ten separator-separated words and rejects eleven")
  void shouldCountWordsSeparatedByMarks() {
    List<List<String>> captured = runAndCaptureWords("a,b.c;d:e!f?g\"h\u201Ci\u201Dj");

    assertThat(captured.get(0)).hasSize(10);

    assertRejected("a,b.c;d:e!f?g\"h\u201Ci\u201Dj,k", 0, 10,
        "Search value must have 10 words or fewer");
  }

  @Test
  @DisplayName("Counts separator marks toward the code-point limit on the trimmed value")
  void shouldCountSeparatorMarksTowardCodePointLimit() {
    List<List<String>> captured = runAndCaptureWords(" " + "a".repeat(95) + ",,,,,");

    assertThat(captured.get(0)).containsExactly("a".repeat(95));

    assertRejected("a".repeat(95) + ",,,,,,", 0, 10,
        "Search value must be 100 characters or fewer");
  }

  @Test
  @DisplayName("Rejects a negative page")
  void shouldRejectNegativePage() {
    assertRejected("john", -1, 10, "Page must be zero or greater");

    verify(clientSearchService, never()).countAutocomplete(anyList());
  }

  @Test
  @DisplayName("Rejects a size outside one to one hundred")
  void shouldRejectSizeOutOfBounds() {
    assertRejected("john", 0, 0, "Size must be between 1 and 100");
    assertRejected("john", 0, 101, "Size must be between 1 and 100");
    assertRejected("john", 0, -1, "Size must be between 1 and 100");

    verify(clientSearchService, never()).countAutocomplete(anyList());
  }

  @Test
  @DisplayName("Accepts the page and size boundaries")
  void shouldAcceptPageAndSizeBoundaries() {
    when(clientSearchService.countAutocomplete(anyList())).thenReturn(Mono.just(0L));

    StepVerifier.create(controller.autocompleteClients(
            "john", 0, 1, new MockServerHttpResponse()))
        .verifyComplete();
    StepVerifier.create(controller.autocompleteClients(
            "john", 0, 100, new MockServerHttpResponse()))
        .verifyComplete();
    StepVerifier.create(controller.autocompleteClients(
            "john", 2147483647, 100, new MockServerHttpResponse()))
        .verifyComplete();
  }

  @Test
  @DisplayName("Sets a zero total header and skips the page query when nothing matches")
  void shouldSetZeroHeaderWithoutPageQuery() {
    MockServerHttpResponse response = new MockServerHttpResponse();
    when(clientSearchService.countAutocomplete(anyList())).thenReturn(Mono.just(0L));

    StepVerifier.create(controller.autocompleteClients("john", 0, 10, response))
        .verifyComplete();

    assertThat(response.getHeaders().getFirst("X-Total-Count")).isEqualTo("0");
    verify(clientSearchService, never()).searchAutocomplete(anyList(), anyInt(), anyInt());
  }

  @Test
  @DisplayName("Sets the true total and skips the page query past the last page")
  void shouldSetTrueTotalPastTheEnd() {
    MockServerHttpResponse response = new MockServerHttpResponse();
    when(clientSearchService.countAutocomplete(anyList())).thenReturn(Mono.just(15L));

    StepVerifier.create(controller.autocompleteClients("john", 2, 10, response))
        .verifyComplete();

    assertThat(response.getHeaders().getFirst("X-Total-Count")).isEqualTo("15");
    verify(clientSearchService, never()).searchAutocomplete(anyList(), anyInt(), anyInt());
  }

  @Test
  @DisplayName("Streams clients with the total header inside the page range")
  void shouldStreamClientsWithTotalHeader() {
    MockServerHttpResponse response = new MockServerHttpResponse();
    ClientPublicViewDto client = ClientPublicViewDto.builder()
        .clientNumber("00000272")
        .build();
    when(clientSearchService.countAutocomplete(anyList())).thenReturn(Mono.just(15L));
    when(clientSearchService.searchAutocomplete(List.of("john"), 0, 10))
        .thenReturn(Flux.just(client));

    StepVerifier.create(controller.autocompleteClients("john", 0, 10, response))
        .expectNext(client)
        .verifyComplete();

    assertThat(response.getHeaders().getFirst("X-Total-Count")).isEqualTo("15");
  }

  @Test
  @DisplayName("Carries the bad request status and reason on the typed exception")
  void shouldCarryStatusAndReasonOnTypedException() {
    InvalidSearchParameterException exception =
        new InvalidSearchParameterException("Search value must not be blank");

    assertThat(exception.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    assertThat(exception.getReason()).isEqualTo("Search value must not be blank");
  }
}
