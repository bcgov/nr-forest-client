package ca.bc.gov.api.oracle.legacy.repository;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Builds parameterized SQL and bindings for client autocomplete search. */
public final class ClientAutocompleteSql {

  private static final String WORD_PREDICATE_PREFIX_TAIL = "_prefix ESCAPE '\\'\n";

  private static final String WORD_PREDICATE_CONTAINS_TAIL = "_contains ESCAPE '\\'\n";

  private static final String TIER_PREDICATE_PREFIX_TAIL = "_prefix ESCAPE '\\' OR ";

  private ClientAutocompleteSql() {
  }

  /**
   * Builds the count query for the given word count.
   *
   * @param wordCount the number of search words
   * @return the parameterized count SQL
   */
  public static String countSql(int wordCount) {
    return "SELECT COUNT(*) AS TOTAL_COUNT\nFROM THE.FOREST_CLIENT\nWHERE "
        + buildPredicate(wordCount);
  }

  /**
   * Builds the paged data query for the given word count.
   *
   * @param wordCount the number of search words
   * @return the parameterized data SQL
   */
  public static String dataSql(int wordCount) {
    StringBuilder sql = new StringBuilder();
    sql.append("SELECT\n")
        .append("  CLIENT_NUMBER,\n")
        .append("  CLIENT_NAME,\n")
        .append("  LEGAL_FIRST_NAME,\n")
        .append("  LEGAL_MIDDLE_NAME,\n")
        .append("  CLIENT_STATUS_CODE,\n")
        .append("  CLIENT_TYPE_CODE,\n")
        .append("  CLIENT_ACRONYM\n")
        .append("FROM (\n")
        .append("  SELECT\n")
        .append("    c.CLIENT_NUMBER,\n")
        .append("    c.CLIENT_NAME,\n")
        .append("    c.LEGAL_FIRST_NAME,\n")
        .append("    c.LEGAL_MIDDLE_NAME,\n")
        .append("    c.CLIENT_STATUS_CODE,\n")
        .append("    c.CLIENT_TYPE_CODE,\n")
        .append("    c.CLIENT_ACRONYM,\n")
        .append("    (\n")
        .append(buildScoreExpression(wordCount))
        .append("\n    ) AS match_score,\n")
        .append("    ")
        .append(buildTierExpression(wordCount))
        .append(" AS prefix_tier\n")
        .append("  FROM THE.FOREST_CLIENT c\n")
        .append("  WHERE ")
        .append(buildPredicate(wordCount))
        .append("\n)\n")
        .append("ORDER BY\n")
        .append("  prefix_tier DESC,\n")
        .append("  match_score DESC,\n")
        .append("  CLIENT_NAME ASC,\n")
        .append("  LEGAL_FIRST_NAME ASC,\n")
        .append("  CLIENT_NUMBER ASC\n")
        .append("OFFSET :offset ROWS FETCH NEXT :size ROWS ONLY");
    return sql.toString();
  }

  /**
   * Builds the named parameter bindings for the supplied words.
   *
   * @param words the normalized search words
   * @return the ordered parameter bindings
   */
  public static Map<String, Object> wordBindings(List<String> words) {
    LinkedHashMap<String, Object> bindings = new LinkedHashMap<>();
    bindings.put("word_count", words.size());
    for (int i = 0; i < words.size(); i++) {
      int n = i + 1;
      String upperWord = words.get(i).toUpperCase(Locale.ROOT);
      String escapedUpper = escapeLike(upperWord);
      bindings.put("w" + n + "_prefix", escapedUpper + "%");
      bindings.put("w" + n + "_contains", "%" + escapedUpper + "%");
      bindings.put("w" + n + "_upper", upperWord);
    }
    return bindings;
  }

  /**
   * Builds the phrase-contains binding value for the supplied words.
   *
   * @param words the normalized search words
   * @return the LIKE-ready phrase parameter value
   */
  public static String phrase(List<String> words) {
    return "%" + escapeLike(String.join(" ", words).toUpperCase(Locale.ROOT)) + "%";
  }

  /**
   * Escapes LIKE wildcard characters in a value.
   *
   * @param value the value to escape
   * @return the escaped value
   */
  public static String escapeLike(String value) {
    return value
        .replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_");
  }

  private static String buildPredicate(int wordCount) {
    StringBuilder predicate = new StringBuilder();
    for (int i = 0; i < wordCount; i++) {
      if (i > 0) {
        predicate.append("\n  AND ");
      }
      int n = i + 1;
      predicate.append("(\n")
          .append("  UPPER(CLIENT_NUMBER) LIKE :w").append(n).append(WORD_PREDICATE_PREFIX_TAIL)
          .append("  OR UPPER(CLIENT_ACRONYM) LIKE :w").append(n)
          .append(WORD_PREDICATE_PREFIX_TAIL)
          .append("  OR UPPER(CLIENT_NAME) LIKE :w").append(n).append(WORD_PREDICATE_PREFIX_TAIL)
          .append("  OR UPPER(LEGAL_FIRST_NAME) LIKE :w").append(n)
          .append(WORD_PREDICATE_PREFIX_TAIL)
          .append("  OR UPPER(LEGAL_MIDDLE_NAME) LIKE :w").append(n)
          .append(WORD_PREDICATE_PREFIX_TAIL)
          .append("  OR UPPER(CLIENT_NUMBER) LIKE :w").append(n)
          .append(WORD_PREDICATE_CONTAINS_TAIL)
          .append("  OR UPPER(CLIENT_ACRONYM) LIKE :w").append(n)
          .append(WORD_PREDICATE_CONTAINS_TAIL)
          .append("  OR UPPER(CLIENT_NAME) LIKE :w").append(n)
          .append(WORD_PREDICATE_CONTAINS_TAIL)
          .append("  OR UPPER(LEGAL_FIRST_NAME) LIKE :w").append(n)
          .append(WORD_PREDICATE_CONTAINS_TAIL)
          .append("  OR UPPER(LEGAL_MIDDLE_NAME) LIKE :w").append(n)
          .append(WORD_PREDICATE_CONTAINS_TAIL)
          .append("  OR (\n")
          .append("    :word_count >= 2\n")
          .append("    AND (\n")
          .append("      UTL_MATCH.JARO_WINKLER_SIMILARITY(")
          .append("UPPER(LEGAL_FIRST_NAME), :w").append(n).append("_upper) >= 90\n")
          .append("      OR UTL_MATCH.JARO_WINKLER_SIMILARITY(")
          .append("UPPER(CLIENT_NAME), :w").append(n).append("_upper) >= 90\n")
          .append("    )\n")
          .append("  )\n")
          .append(")");
    }
    return predicate.toString();
  }

  private static String buildScoreExpression(int wordCount) {
    StringBuilder score = new StringBuilder();
    score.append("      (\n");
    for (int i = 0; i < wordCount; i++) {
      if (i > 0) {
        score.append("\n        + ");
      }
      int n = i + 1;
      score.append("(\n")
          .append("          CASE WHEN UPPER(c.CLIENT_NUMBER) LIKE :w").append(n)
          .append("_prefix ESCAPE '\\' THEN 1000 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.CLIENT_ACRONYM) LIKE :w").append(n)
          .append("_prefix ESCAPE '\\' THEN 800 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.CLIENT_NAME) LIKE :w").append(n)
          .append("_prefix ESCAPE '\\' THEN 900 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.LEGAL_FIRST_NAME) LIKE :w").append(n)
          .append("_prefix ESCAPE '\\' THEN 700 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.LEGAL_MIDDLE_NAME) LIKE :w").append(n)
          .append("_prefix ESCAPE '\\' THEN 600 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.CLIENT_NUMBER) LIKE :w").append(n)
          .append("_contains ESCAPE '\\' THEN 500 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.CLIENT_ACRONYM) LIKE :w").append(n)
          .append("_contains ESCAPE '\\' THEN 450 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.CLIENT_NAME) LIKE :w").append(n)
          .append("_contains ESCAPE '\\' THEN 400 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.LEGAL_FIRST_NAME) LIKE :w").append(n)
          .append("_contains ESCAPE '\\' THEN 350 ELSE 0 END\n")
          .append("          + CASE WHEN UPPER(c.LEGAL_MIDDLE_NAME) LIKE :w").append(n)
          .append("_contains ESCAPE '\\' THEN 300 ELSE 0 END\n")
          .append("        )");
    }
    score.append("\n      )\n")
        .append("      + (\n")
        .append("        CASE\n")
        .append("          WHEN :word_count >= 2 THEN\n");
    for (int i = 0; i < wordCount; i++) {
      if (i > 0) {
        score.append("            +\n");
      }
      int n = i + 1;
      score.append("            CASE\n")
          .append("              WHEN GREATEST(\n")
          .append("                NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(")
          .append("UPPER(c.LEGAL_FIRST_NAME), :w").append(n).append("_upper), 0),\n")
          .append("                NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(")
          .append("UPPER(c.CLIENT_NAME), :w").append(n).append("_upper), 0)\n")
          .append("              ) >= 90 THEN\n")
          .append("                GREATEST(\n")
          .append("                  NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(")
          .append("UPPER(c.LEGAL_FIRST_NAME), :w").append(n).append("_upper), 0),\n")
          .append("                  NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(")
          .append("UPPER(c.CLIENT_NAME), :w").append(n).append("_upper), 0)\n")
          .append("                )\n")
          .append("              ELSE 0\n")
          .append("            END\n");
    }
    score.append("          ELSE 0\n")
        .append("        END\n")
        .append("      )\n")
        .append("      + (\n")
        .append("        CASE\n")
        .append("          WHEN :word_count >= 2\n")
        .append("            AND UPPER(\n")
        .append("              REGEXP_REPLACE(\n")
        .append("                TRIM(\n")
        .append("                  COALESCE(c.LEGAL_FIRST_NAME, '') || ' '\n")
        .append("                  || COALESCE(c.LEGAL_MIDDLE_NAME, '') || ' '\n")
        .append("                  || COALESCE(c.CLIENT_NAME, '')\n")
        .append("                ),\n")
        .append("                '[[:space:]]+',\n")
        .append("                ' '\n")
        .append("              )\n")
        .append("            ) LIKE :phrase_contains ESCAPE '\\'\n")
        .append("          THEN 250\n")
        .append("          ELSE 0\n")
        .append("        END\n")
        .append("      )");
    return score.toString();
  }

  private static String buildTierExpression(int wordCount) {
    StringBuilder tier = new StringBuilder();
    tier.append("CASE WHEN ");
    for (int i = 0; i < wordCount; i++) {
      if (i > 0) {
        tier.append(" AND ");
      }
      int n = i + 1;
      tier.append("(")
          .append("UPPER(c.CLIENT_NUMBER) LIKE :w").append(n).append(TIER_PREDICATE_PREFIX_TAIL)
          .append("UPPER(c.CLIENT_ACRONYM) LIKE :w").append(n).append(TIER_PREDICATE_PREFIX_TAIL)
          .append("UPPER(c.CLIENT_NAME) LIKE :w").append(n).append(TIER_PREDICATE_PREFIX_TAIL)
          .append("UPPER(c.LEGAL_FIRST_NAME) LIKE :w").append(n)
          .append(TIER_PREDICATE_PREFIX_TAIL)
          .append("UPPER(c.LEGAL_MIDDLE_NAME) LIKE :w").append(n)
          .append("_prefix ESCAPE '\\'")
          .append(")");
    }
    tier.append(" THEN 1 ELSE 0 END");
    return tier.toString();
  }
}
