package ca.bc.gov.api.oracle.legacy.controller;

import static org.assertj.core.api.Assertions.assertThat;

import ca.bc.gov.api.oracle.legacy.AbstractTestContainerIntegrationTest;
import ca.bc.gov.api.oracle.legacy.dto.ClientPublicViewDto;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

@DisplayName("Integration Test | Client Search Autocomplete Matching")
class ClientSearchAutocompleteMatchingIntegrationTest
    extends AbstractTestContainerIntegrationTest {

  private List<String> autocompleteNumbers(String value, int page, int size) {
    return webTestClient
        .get()
        .uri(builder -> builder
            .path("/api/clients/search/autocomplete")
            .queryParam("value", value)
            .queryParam("page", page)
            .queryParam("size", size)
            .build())
        .exchange()
        .expectStatus().isOk()
        .expectBodyList(ClientPublicViewDto.class)
        .returnResult()
        .getResponseBody()
        .stream()
        .map(ClientPublicViewDto::getClientNumber)
        .toList();
  }

  private List<String> autocompleteNumbers(String value) {
    return autocompleteNumbers(value, 0, 100);
  }

  private void assertEmptyResult(String value) {
    webTestClient
        .get()
        .uri(builder -> builder
            .path("/api/clients/search/autocomplete")
            .queryParam("value", value)
            .build())
        .exchange()
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "0")
        .expectBody().json("[]");
  }

  @Test
  @DisplayName("Prefix and contains match the client number field")
  void shouldMatchClientNumber() {
    assertThat(autocompleteNumbers("00000381")).containsExactly("00000381");
    assertThat(autocompleteNumbers("0000381")).containsExactly("00000381");
  }

  @Test
  @DisplayName("Prefix and contains match the client acronym field")
  void shouldMatchClientAcronym() {
    assertThat(autocompleteNumbers("UWACRF9")).containsExactly("00000382");
    assertThat(autocompleteNumbers("WACRF9")).containsExactly("00000382");
  }

  @Test
  @DisplayName("Prefix and contains match the client name field")
  void shouldMatchClientName() {
    assertThat(autocompleteNumbers("EUNMFXT")).containsExactly("00000383");
    assertThat(autocompleteNumbers("UNMFXT")).containsExactly("00000383");
  }

  @Test
  @DisplayName("Prefix and contains match the legal first name field")
  void shouldMatchLegalFirstName() {
    assertThat(autocompleteNumbers("IXFNAAB")).containsExactly("00000384");
    assertThat(autocompleteNumbers("XFNAAB")).containsExactly("00000384");
  }

  @Test
  @DisplayName("Prefix and contains match the legal middle name field")
  void shouldMatchLegalMiddleName() {
    assertThat(autocompleteNumbers("OVMNAAB")).containsExactly("00000385");
    assertThat(autocompleteNumbers("VMNAAB")).containsExactly("00000385");
  }

  @Test
  @DisplayName("Matches the John Smith fixtures by a partial client name")
  void shouldMatchJohnSmithByPartialName() {
    assertThat(autocompleteNumbers("SMI"))
        .containsExactly("00000271", "00000272", "00000273");
  }

  @Test
  @DisplayName("Matches a comma-separated value per word and by trailing prefix")
  void shouldMatchValueWithPunctuationSeparators() {
    // "Smith, John" tokenizes as SMITH and JOHN: SMITH prefixes the client name and
    // JOHN prefixes the first name on both John Smith fixtures; the composed-name
    // bonus needs the typed phrase in first-middle-surname order, so neither row
    // earns it and the client number breaks the tie.
    assertThat(autocompleteNumbers("Smith, John"))
        .containsExactly("00000271", "00000272");

    assertThat(autocompleteNumbers("Smith,"))
        .containsExactly("00000271", "00000272");
  }

  @Test
  @DisplayName("Matches case-insensitively with identical bodies")
  void shouldMatchCaseInsensitively() {
    assertThat(autocompleteNumbers("eunmfxt"))
        .isEqualTo(autocompleteNumbers("EunMfxt"))
        .isEqualTo(autocompleteNumbers("EUNMFXT"))
        .containsExactly("00000383");
  }

  @Test
  @DisplayName("Treats percent as a literal character")
  void shouldTreatPercentAsLiteral() {
    assertThat(autocompleteNumbers("%")).containsExactly("00000241");
    assertThat(autocompleteNumbers("%%")).isEmpty();
    assertThat(autocompleteNumbers("\\%")).isEmpty();
  }

  @Test
  @DisplayName("Treats underscore as a literal character")
  void shouldTreatUnderscoreAsLiteral() {
    assertThat(autocompleteNumbers("_")).containsExactly("00000242");
    assertThat(autocompleteNumbers("_\\")).isEmpty();
  }

  @Test
  @DisplayName("Treats the backslash as a literal character")
  void shouldTreatBackslashAsLiteral() {
    assertThat(autocompleteNumbers("\\")).containsExactly("00000243");
    assertThat(autocompleteNumbers("ZXQ")).containsExactly(
        "00000241", "00000243", "00000242");
  }

  @ParameterizedTest
  @ValueSource(strings = {
      "' OR '1'='1",
      "'; DROP TABLE x; --",
      "%' OR 1=1 --",
      "\\' --",
      "O'BRIEN",
      "--",
      "/*"})
  @DisplayName("Returns no matches and no SQL error for injection style values")
  void shouldReturnNoMatchesForInjectionStyleValues(String value) {
    assertEmptyResult(value);
  }

  @Test
  @DisplayName("Matches accented input with the same accents")
  void shouldMatchAccentedInput() {
    assertThat(autocompleteNumbers("josé")).containsExactly("00000251");
  }

  @Test
  @DisplayName("Does not fold accents on either side")
  void shouldNotFoldAccents() {
    assertEmptyResult("JOSE");
  }

  @Test
  @DisplayName("Does not match the sharp s upper-cased on the Java side")
  void shouldNotMatchSharpSAfterJavaUppercasing() {
    assertEmptyResult("straße");
  }

  @Test
  @DisplayName("Never fuzzy-matches a single word")
  void shouldNotFuzzyMatchSingleWord() {
    // Verified on Oracle: JOHNN scores 96 against the stored first name JOHN under
    // UTL_MATCH.JARO_WINKLER_SIMILARITY and is not a prefix or substring of any
    // stored value, so the empty body pins the two-word fuzzy gate, not a weak score.
    assertEmptyResult("JOHNN");
  }

  @Test
  @DisplayName("Matches a single word by contains only")
  void shouldMatchSingleWordByContainsOnly() {
    assertThat(autocompleteNumbers("JON")).containsExactly("00000273");
  }

  @Test
  @DisplayName("Fuzzy-matches a two-word typo on the first name")
  void shouldFuzzyMatchTwoWordTypo() {
    assertThat(autocompleteNumbers("JON SMITH"))
        .containsExactly("00000271", "00000272");
  }

  @Test
  @DisplayName("Excludes a fuzzy pair below the threshold")
  void shouldExcludeBelowThresholdFuzzyMatch() {
    assertEmptyResult("JOHN SMYTH");
  }

  @Test
  @DisplayName("Includes the pair at exactly ninety and excludes the pair at eighty-nine")
  void shouldMatchAtExactThreshold() {
    assertThat(autocompleteNumbers("TKBNDAA1 TKAPBND2"))
        .containsExactly("00000362");
  }

  @Test
  @DisplayName("Ranks the direct match above the fuzzy-only rows")
  void shouldRankDirectMatchAboveFuzzyOnlyRows() {
    assertThat(autocompleteNumbers("JON SMIIT"))
        .containsExactly("00000273", "00000271", "00000272");
  }

  @Test
  @DisplayName("Returns empty when one of two words matches nothing")
  void shouldReturnEmptyWhenOneWordMatchesNothing() {
    assertEmptyResult("JOHN ZZZZ");
  }

  @Test
  @DisplayName("Matches a repeated word")
  void shouldMatchRepeatedWord() {
    assertThat(autocompleteNumbers("PGCNTT PGCNTT"))
        .containsExactly("00000521", "00000522", "00000523", "00000524",
            "00000525", "00000526", "00000527", "00000528", "00000529",
            "00000530", "00000531", "00000532");
  }

  @Test
  @DisplayName("Matches the same rows regardless of word order")
  void shouldMatchRegardlessOfWordOrder() {
    assertThat(autocompleteNumbers("SMITH JOHN"))
        .containsExactlyInAnyOrderElementsOf(autocompleteNumbers("JOHN SMITH"));
  }

  @Test
  @DisplayName("Applies the composed-name bonus when the middle name is null")
  void shouldApplyComposedNameBonusWithNullMiddleName() {
    assertThat(autocompleteNumbers("JOHN SMITH"))
        .containsExactly("00000272", "00000271");
  }

  @Test
  @DisplayName("Returns only rows whose composed name contains the phrase")
  void shouldReturnOnlyRowsWhoseComposedNameContainsThePhrase() {
    // 00000271 (JOHN JAMES SMITH) matches every word and its composed name contains
    // the whole phrase, so it is returned with the 250 bonus; 00000272 (JOHN SMITH,
    // NULL middle) is excluded because JAMES matches none of its searchable fields.
    assertThat(autocompleteNumbers("JOHN JAMES SMITH"))
        .containsExactly("00000271");
  }

  @Test
  @DisplayName("Does not split words on a non-breaking space")
  void shouldNotSplitOnNonBreakingSpace() {
    assertEmptyResult("TKGROUPT\u00A0NEVER");
  }

  @Test
  @DisplayName("Ranks the prefix tier above a higher contains-only score")
  void shouldRankTierAboveScore() {
    assertThat(autocompleteNumbers("QZABC"))
        .containsExactly("00000221", "BQZABC21");
  }

  @Test
  @DisplayName("Ranks the client-name prefix above the acronym prefix")
  void shouldRankNamePrefixAboveAcronymPrefix() {
    assertThat(autocompleteNumbers("ZZORDER1"))
        .containsExactly("00000342", "00000341");
  }

  @Test
  @DisplayName("Tie-breaks equal scores by client name")
  void shouldTieBreakByClientName() {
    assertThat(autocompleteNumbers("TIEGAA1"))
        .containsExactly("00000331", "00000330");
  }

  @Test
  @DisplayName("Tie-breaks by legal first name with the null value last")
  void shouldTieBreakByLegalFirstNameWithNullLast() {
    assertThat(autocompleteNumbers("TKGROUPT"))
        .containsExactly("00000262", "00000263", "00000261");
  }

  @Test
  @DisplayName("Tie-breaks by client number when names and first names are equal")
  void shouldTieBreakByClientNumber() {
    assertThat(autocompleteNumbers("TKGROUP2"))
        .containsExactly("00000321", "00000322");
  }

  @Test
  @DisplayName("Ranks the higher fuzzy-only score first")
  void shouldRankHigherFuzzyScoreFirst() {
    assertThat(autocompleteNumbers("JON TKFZORD1"))
        .containsExactly("00000351", "00000352");
  }

  @Test
  @DisplayName("Returns identical bodies for five identical requests")
  void shouldReturnIdenticalBodiesForRepeatedRequests() {
    List<String> reference = autocompleteNumbers("QZABC");

    for (int i = 0; i < 4; i++) {
      assertThat(autocompleteNumbers("QZABC")).isEqualTo(reference);
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"NANAIMO", "MOMOA", "FAMILY"})
  @DisplayName("Does not search DBA, address, or contact fields")
  void shouldNotSearchOutOfScopeFields(String value) {
    assertEmptyResult(value);
  }

  @Test
  @DisplayName("Returns rows of every client status without a status filter")
  void shouldReturnAllStatuses() {
    List<ClientPublicViewDto> rows = webTestClient
        .get()
        .uri(builder -> builder
            .path("/api/clients/search/autocomplete")
            .queryParam("value", "ZXKWT")
            .build())
        .exchange()
        .expectStatus().isOk()
        .expectHeader().valueEquals("X-Total-Count", "4")
        .expectBodyList(ClientPublicViewDto.class)
        .returnResult()
        .getResponseBody();

    assertThat(rows).extracting(ClientPublicViewDto::getClientNumber)
        .containsExactly("00000232", "00000231", "00000233", "00000234");
    assertThat(rows).extracting(ClientPublicViewDto::getClientStatusCode)
        .containsExactlyInAnyOrder("DEC", "DAC", "REC", "SPN");
  }
}
