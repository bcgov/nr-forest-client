package ca.bc.gov.api.oracle.legacy.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("Unit Test | Client Autocomplete SQL Builder")
class ClientAutocompleteSqlTest {

  @Test
  @DisplayName("Escapes the backslash by doubling it")
  void shouldEscapeBackslash() {
    assertThat(ClientAutocompleteSql.escapeLike("\\")).isEqualTo("\\\\");
  }

  @Test
  @DisplayName("Escapes percent and underscore for LIKE")
  void shouldEscapeLikeWildcards() {
    assertThat(ClientAutocompleteSql.escapeLike("%")).isEqualTo("\\%");
    assertThat(ClientAutocompleteSql.escapeLike("_")).isEqualTo("\\_");
    assertThat(ClientAutocompleteSql.escapeLike("ABC")).isEqualTo("ABC");
  }

  @Test
  @DisplayName("Escapes the backslash before wildcards")
  void shouldEscapeBackslashBeforeWildcards() {
    String escaped = ClientAutocompleteSql.escapeLike("\\%");
    assertThat(escaped).isEqualTo("\\\\\\%");
    assertThat(escaped).hasSize(4);

    assertThat(ClientAutocompleteSql.escapeLike("%_")).isEqualTo("\\%\\_");
  }

  @Test
  @DisplayName("Binds prefix, contains, and upper values per word")
  void shouldBindWordParameters() {
    Map<String, Object> bindings = ClientAutocompleteSql.wordBindings(List.of("jo_hn%"));

    assertThat(bindings)
        .containsEntry("word_count", 1)
        .containsEntry("w1_prefix", "JO\\_HN\\%%")
        .containsEntry("w1_contains", "%JO\\_HN\\%%")
        .containsEntry("w1_upper", "JO_HN%");
  }

  @Test
  @DisplayName("Numbers word bindings in order for multiple words")
  void shouldNumberWordBindings() {
    Map<String, Object> bindings =
        ClientAutocompleteSql.wordBindings(List.of("ab", "cd"));

    assertThat(bindings.keySet()).containsExactly(
        "word_count",
        "w1_prefix", "w1_contains", "w1_upper",
        "w2_prefix", "w2_contains", "w2_upper");
    assertThat(bindings)
        .containsEntry("word_count", 2)
        .containsEntry("w2_prefix", "CD%")
        .containsEntry("w2_upper", "CD");
  }

  @Test
  @DisplayName("Builds the escaped upper-case phrase binding")
  void shouldBuildPhraseBinding() {
    assertThat(ClientAutocompleteSql.phrase(List.of("john", "smith")))
        .isEqualTo("%JOHN SMITH%");
    assertThat(ClientAutocompleteSql.phrase(List.of("a_b")))
        .isEqualTo("%A\\_B%");
    assertThat(ClientAutocompleteSql.phrase(List.of("a%b")))
        .isEqualTo("%A\\%B%");
  }

  @Test
  @DisplayName("Count query uses the parameterized predicate")
  void shouldBuildCountQuery() {
    String sql = ClientAutocompleteSql.countSql(1);

    assertThat(sql).startsWith("SELECT COUNT(*) AS TOTAL_COUNT");
    assertThat(sql)
        .contains("FROM THE.FOREST_CLIENT")
        .contains("UPPER(CLIENT_NUMBER) LIKE :w1_prefix ESCAPE '\\'")
        .contains("UPPER(LEGAL_MIDDLE_NAME) LIKE :w1_contains ESCAPE '\\'")
        .contains("UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(LEGAL_FIRST_NAME), :w1_upper) >= 90")
        .contains("UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(CLIENT_NAME), :w1_upper) >= 90")
        .contains(":word_count >= 2");
  }

  @Test
  @DisplayName("Data query projects the seven public columns and orders by tier and score")
  void shouldBuildDataQuery() {
    String sql = ClientAutocompleteSql.dataSql(1);

    assertThat(sql)
        .contains("CLIENT_NUMBER,")
        .contains("CLIENT_NAME,")
        .contains("LEGAL_FIRST_NAME,")
        .contains("LEGAL_MIDDLE_NAME,")
        .contains("CLIENT_STATUS_CODE,")
        .contains("CLIENT_TYPE_CODE,")
        .contains("CLIENT_ACRONYM")
        .contains("AS match_score,")
        .contains("AS prefix_tier")
        .contains("THEN 250")
        .contains(":phrase_contains ESCAPE '\\'")
        .contains("ORDER BY")
        .contains("prefix_tier DESC,")
        .contains("match_score DESC,")
        .contains("CLIENT_NAME ASC,")
        .contains("LEGAL_FIRST_NAME ASC,")
        .contains("CLIENT_NUMBER ASC")
        .contains("OFFSET :offset ROWS FETCH NEXT :size ROWS ONLY");
  }

  @Test
  @DisplayName("Repeats the predicate fragment per word")
  void shouldRepeatPredicatePerWord() {
    assertThat(ClientAutocompleteSql.dataSql(1)).doesNotContain(":w2_");
    assertThat(ClientAutocompleteSql.dataSql(2)).contains(":w2_prefix");
    assertThat(ClientAutocompleteSql.countSql(3)).contains(":w3_upper");
  }

  @Test
  @DisplayName("Count and data queries share the same WHERE text")
  void shouldSharePredicateBetweenCountAndDataQueries() {
    String countSql = ClientAutocompleteSql.countSql(2);
    String dataSql = ClientAutocompleteSql.dataSql(2);

    String countPredicate = countSql.substring(countSql.indexOf("WHERE ") + 6);
    String dataPredicate = dataSql.substring(
        dataSql.indexOf("WHERE ") + 6, dataSql.indexOf("\n)\nORDER BY"));

    assertThat(dataPredicate).isEqualTo(countPredicate);
  }
}
