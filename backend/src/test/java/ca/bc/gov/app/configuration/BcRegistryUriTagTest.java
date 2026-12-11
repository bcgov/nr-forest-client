package ca.bc.gov.app.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

@DisplayName("Unit Test | BC Registry metrics URI tag")
class BcRegistryUriTagTest {

  @ParameterizedTest(name = "{0} -> {1}")
  @CsvSource({
    "/registry-search/api/v2/search/businesses, bcregistry:facet",
    "https://api.connect.gov.bc.ca/registry-search/api/v2/search/businesses, bcregistry:facet",
    "/registry-search/api/v2/search/businesses?rows=100, bcregistry:facet",
    "/registry-search/api/v1/businesses/FM0845360/documents/requests, bcregistry:docreq",
    "https://api.connect.gov.bc.ca/registry-search/api/v1/businesses/C0123456/documents/requests,"
        + " bcregistry:docreq",
    "/registry-search/api/v1/businesses/FM0845360/documents/aa0a00a0a, bcregistry:docget",
    "/registry-search/api/v1/businesses/C0123456/documents/KEY-1, bcregistry:docget",
    "/registry-search/api/v1/businesses/C0123456, bcregistry:other",
    "/registry-search/api/v1/businesses/C0123456/documents, bcregistry:other",
    "/some/other/service, bcregistry:other",
  })
  @DisplayName("collapses an expanded path onto one of the four bounded tags")
  void shouldMapKnownPaths(String rawUri, String expected) {
    assertThat(GlobalServiceConfiguration.bcregistryUriTag(rawUri)).isEqualTo(expected);
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(strings = {"   ", "?"})
  @DisplayName("never throws and always returns a bounded tag for unusable input")
  void shouldHandleUnusableInput(String rawUri) {
    assertThat(GlobalServiceConfiguration.bcregistryUriTag(rawUri)).isEqualTo("bcregistry:other");
  }

  @Test
  @DisplayName("keeps the tag cardinality bounded across many identifiers")
  void shouldNotLeakIdentifiersIntoTags() {
    assertThat(
            GlobalServiceConfiguration.bcregistryUriTag(
                "/registry-search/api/v1/businesses/FM0845360/documents/KEY-1"))
        .doesNotContain("FM0845360")
        .doesNotContain("KEY-1");

    assertThat(
            GlobalServiceConfiguration.bcregistryUriTag(
                "/registry-search/api/v1/businesses/CP9999999/documents/zzz9"))
        .isEqualTo("bcregistry:docget");
  }

  @Test
  @DisplayName("classifies a document-request before a document-fetch of the same shape")
  void shouldPreferDocRequestOverDocGet() {
    // ".../documents/requests" also matches the generic ".../documents/{key}" shape, so ordering
    // decides the tag; a regression here would merge two very different latency profiles.
    assertThat(
            GlobalServiceConfiguration.bcregistryUriTag(
                "/registry-search/api/v1/businesses/C0123456/documents/requests"))
        .isEqualTo("bcregistry:docreq");
  }
}
