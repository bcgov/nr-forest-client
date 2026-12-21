# Client Search Autocomplete Contract

This document freezes the public contract and Oracle SQL shape for the read-only
endpoint `GET /api/clients/search/autocomplete` in the Forest Client public API.
It describes the implemented endpoint.

Contract: GitHub issue 2716. Implementation: GitHub issue 2717. Parent epic: 2715.

## Endpoint

- Method: `GET`
- Path: `/api/clients/search/autocomplete`
- Produces: `application/json`
- Returns public client records that match a typed autocomplete value.

## Query parameters

| Name | Type | Required | Default | Rules |
| --- | --- | --- | --- | --- |
| `value` | string | yes | none | Trimmed before validation and matching. Blank after trim returns `400 Bad Request`. Limited to 100 Unicode code points and 10 words after trimming and tokenization; over either limit returns `400 Bad Request`. `%`, `_`, and `\` are literal characters (not LIKE wildcards or escape characters). ASCII whitespace (space, tab, carriage return, line feed, form feed, vertical tab) and the punctuation separator marks — comma, period, semicolon, colon, exclamation mark, question mark, straight double quote, and curly double quotes U+201C/U+201D — separate words; the limits count on the trimmed value. Apostrophe, right single quotation mark (U+2019), hyphen, underscore, backslash, percent, and slash stay part of a word. A non-breaking space is part of a word. |
| `page` | integer | no | `0` | Zero-based. Negative value returns `400 Bad Request`. An out-of-range page returns `200 OK` with an empty array and the true total count. |
| `size` | integer | no | `10` | Must be `1..100` inclusive. Any value outside `1..100` returns `400 Bad Request`. |

Validation: a missing `value` parameter, a blank `value` (after trim), an
over-length or over-word-count `value`, negative `page`, `size` outside
`1..100`, or non-integer format returns `400 Bad Request`.

## Response

- Status: `200 OK`
- Body: JSON array of `ClientPublicViewDto` objects (existing public client view).
- Header: `X-Total-Count` = total number of matching clients across all pages for
  the same predicate.
- Null fields are omitted from JSON objects because the DTO uses
  `@JsonInclude(JsonInclude.Include.NON_NULL)`. The internal count property is
  not serialized (`@JsonIgnore`).

`ClientPublicViewDto` fields (no score field):

| Field | Type | Description |
| --- | --- | --- |
| `clientNumber` | string | Client number. |
| `clientName` | string | Individual last name or company name. |
| `legalFirstName` | string | Individual first name; omitted when null. |
| `legalMiddleName` | string | Individual middle name; omitted when null. |
| `clientStatusCode` | string | Client status (`ACT`, `DAC`, `DEC`, `REC`, `SPN`, etc.). |
| `clientTypeCode` | string | Client type (`A`, `B`, `C`, `F`, `G`, `I`, `L`, `P`, `R`, `S`, `T`, `U`). |
| `acronym` | string | Client acronym; omitted when null. |

The internal match score and prefix tier are computed for ordering only and are
not returned.

### Edge cases

| Case | Status | Body | `X-Total-Count` |
| --- | --- | --- | --- |
| No matches | `200 OK` | `[]` | `0` |
| Out-of-range `page` | `200 OK` | `[]` | True total for the predicate |
| Missing `value` parameter | `400 Bad Request` | Reason message. The body never includes the submitted value. | not required |
| Blank `value` | `400 Bad Request` | Reason message. The body never includes the submitted value. | not required |
| `value` longer than 100 characters | `400 Bad Request` | Reason message. The body never includes the submitted value. | not required |
| `value` with more than 10 words | `400 Bad Request` | Reason message. The body never includes the submitted value. | not required |
| Negative `page` | `400 Bad Request` | Reason message. The body never includes the submitted value. | not required |
| `size` outside `1..100` | `400 Bad Request` | Reason message. The body never includes the submitted value. | not required |

`X-Total-Count` uses a count-first pattern: the total comes from the count query
before the body is streamed, so the header is present for empty and non-empty results.

## Matching and ordering

### Searchable fields (case-insensitive)

Only these fields are searchable: `CLIENT_NUMBER`, `CLIENT_ACRONYM`,
`CLIENT_NAME`, `LEGAL_FIRST_NAME`, `LEGAL_MIDDLE_NAME`.

Out of scope: DBA, address, postal code, email, and contact search. All client
statuses are returned (no status filter).

### Per-word rule

The trimmed `value` is split by ASCII whitespace and by the separator marks:
comma, period, semicolon, colon, exclamation mark, question mark, straight double
quote, and the curly double quotes U+201C and U+201D. Each mark is replaced by a
space before the whitespace split, so tokens never contain a separator; a value
made only of separators and whitespace yields no words and an empty result. The
apostrophe and the right single quotation mark (U+2019) are not separators, so
`O'BRIEN` keeps its apostrophe, and the hyphen stays inside hyphenated names.
Every typed word must match at least one searchable field by prefix (field starts
with word) or contains (field contains word). A row is returned only when every
word qualifies. The prefix tier decides prefix-first ordering and the weights
decide order within a tier.

For example, `Smith, John` is matched per word: `SMITH` on the client name and
`JOHN` on the first name. The composed-name bonus still requires the typed phrase
to appear in the composed name in first-middle-surname order, so `Smith, John`
matches a client stored as `JOHN SMITH` per word without earning the bonus.

### Fuzzy scoring (two or more words only)

For queries with two or more words, Jaro-Winkler similarity is evaluated per word
against `LEGAL_FIRST_NAME` and `CLIENT_NAME` separately:

- Function: `UTL_MATCH.JARO_WINKLER_SIMILARITY` (supplied package function, 0-100 scale).
- Threshold: `90`.
- A word qualifies as fuzzy when either field score is >= `90`.
- The word's fuzzy contribution is the higher of the two field scores, but only
  when that value is >= `90`; otherwise the contribution is `0`. The predicate and
  the score use the same 90 threshold.
- The query fuzzy score is the sum of per-word fuzzy contributions.

Single-word queries do not use fuzzy scoring. A multi-word row may qualify by
prefix/contains, fuzzy, or a combination, but every word must qualify by at least
one allowed rule.

### Frozen v1 score expression

The score is internal and not returned. The table below is the frozen v1
expression, revised after FTA feedback (issue 2726): the client-name prefix
weight was raised above the client-acronym prefix weight so a client whose name
starts with the typed word outranks one whose acronym merely starts with it.

| Condition | Value |
| --- | --- |
| Prefix on `CLIENT_NUMBER` | 1000 |
| Prefix on `CLIENT_ACRONYM` | 800 |
| Prefix on `CLIENT_NAME` | 900 |
| Prefix on `LEGAL_FIRST_NAME` | 700 |
| Prefix on `LEGAL_MIDDLE_NAME` | 600 |
| Contains on `CLIENT_NUMBER` | 500 |
| Contains on `CLIENT_ACRONYM` | 450 |
| Contains on `CLIENT_NAME` | 400 |
| Contains on `LEGAL_FIRST_NAME` | 350 |
| Contains on `LEGAL_MIDDLE_NAME` | 300 |
| Composed-name bonus (two+ words only) | 250 when the whole trimmed value, upper-cased and LIKE-escaped, is contained in the composed name; otherwise 0 |
| Fuzzy (two+ words only, per word) | `GREATEST(first_name_score, client_name_score)` when that value >= 90; otherwise 0 |

Composed name: `LEGAL_FIRST_NAME`, `LEGAL_MIDDLE_NAME`, `CLIENT_NAME` joined by
single spaces, with NULL parts skipped and repeated spaces collapsed (for example
with `REGEXP_REPLACE`). The composed-name comparison is case-insensitive and uses
the same LIKE escaping as other contains checks. The composed-name phrase is built
from the separator-split words joined by one space, upper-cased, and LIKE-escaped.

Aggregation (as implemented by the SQL): for each word, the direct contribution is
the sum of every matching direct condition. The row score is the sum over words,
plus the composed-name bonus (and plus per-word fuzzy contributions for two+ word
queries).

Additive-scoring guarantees:

- For the same field, prefix weight exceeds contains weight.
- A direct word match (300 or more) outranks any fuzzy contribution for that word
  (100 or less).
- For queries of up to 20 words, a row with at least one direct match outranks a
  row whose words all match only by fuzzy.

### Ordering

Results are ordered by:

1. `prefix_tier` descending (tier 1 before tier 0). Tier 1 means every typed word
   matches by prefix in at least one of the five searchable fields; tier 0 is
   everything else. The tier is applied before the score.
2. internal score descending;
3. `CLIENT_NAME` ascending;
4. `LEGAL_FIRST_NAME` ascending;
5. `CLIENT_NUMBER` ascending.

## SQL shape

The count query and data query use the same parameterized predicate. The
application trims/normalizes `value`, splits words, escapes `%`, `_`, and `\`
for LIKE, binds each word as parameters, and binds pagination values. No user
input is concatenated into SQL text.

For N words, bind a unique parameter set per word (`:w1_prefix`, `:w1_contains`,
`:w1_upper`, ..., `:wN_*`) and repeat the fixed predicate fragment per word.
For every data query also bind `:phrase_contains` (escaped upper-case whole
trimmed value wrapped with `%` on both sides). It only affects the result when
`:word_count >= 2`.

### Predicate fragment (per word)

```sql
(
  UPPER(CLIENT_NUMBER) LIKE :w1_prefix ESCAPE '\'
  OR UPPER(CLIENT_ACRONYM) LIKE :w1_prefix ESCAPE '\'
  OR UPPER(CLIENT_NAME) LIKE :w1_prefix ESCAPE '\'
  OR UPPER(LEGAL_FIRST_NAME) LIKE :w1_prefix ESCAPE '\'
  OR UPPER(LEGAL_MIDDLE_NAME) LIKE :w1_prefix ESCAPE '\'
  OR UPPER(CLIENT_NUMBER) LIKE :w1_contains ESCAPE '\'
  OR UPPER(CLIENT_ACRONYM) LIKE :w1_contains ESCAPE '\'
  OR UPPER(CLIENT_NAME) LIKE :w1_contains ESCAPE '\'
  OR UPPER(LEGAL_FIRST_NAME) LIKE :w1_contains ESCAPE '\'
  OR UPPER(LEGAL_MIDDLE_NAME) LIKE :w1_contains ESCAPE '\'
  OR (
    :word_count >= 2
    AND (
      UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(LEGAL_FIRST_NAME), :w1_upper) >= 90
      OR UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(CLIENT_NAME), :w1_upper) >= 90
    )
  )
)
```

Bind values per word: `:w1_prefix` = escaped upper-case word + `%`;
`:w1_contains` = `%` + escaped upper-case word + `%`; `:w1_upper` = upper-case word.
`:word_count` = total word count. `:phrase_contains` = `%` + escaped upper-case
separator-split words joined by one space + `%`.
The application escapes `%`, `_`, and `\` before adding LIKE wildcards.

### Count query

```sql
SELECT COUNT(*) AS TOTAL_COUNT
FROM THE.FOREST_CLIENT
WHERE ( /* per-word predicate for :w1 */ )
  AND ( /* per-word predicate for :w2 */ )
  -- Repeat AND (per-word predicate) for each additional word.
;
```

### Data query

```sql
SELECT
  CLIENT_NUMBER,
  CLIENT_NAME,
  LEGAL_FIRST_NAME,
  LEGAL_MIDDLE_NAME,
  CLIENT_STATUS_CODE,
  CLIENT_TYPE_CODE,
  CLIENT_ACRONYM
FROM (
  SELECT
    c.CLIENT_NUMBER,
    c.CLIENT_NAME,
    c.LEGAL_FIRST_NAME,
    c.LEGAL_MIDDLE_NAME,
    c.CLIENT_STATUS_CODE,
    c.CLIENT_TYPE_CODE,
    c.CLIENT_ACRONYM,
    (
      (
        CASE WHEN UPPER(c.CLIENT_NUMBER) LIKE :w1_prefix ESCAPE '\' THEN 1000 ELSE 0 END
        + CASE WHEN UPPER(c.CLIENT_ACRONYM) LIKE :w1_prefix ESCAPE '\' THEN 800 ELSE 0 END
        + CASE WHEN UPPER(c.CLIENT_NAME) LIKE :w1_prefix ESCAPE '\' THEN 900 ELSE 0 END
        + CASE WHEN UPPER(c.LEGAL_FIRST_NAME) LIKE :w1_prefix ESCAPE '\' THEN 700 ELSE 0 END
        + CASE WHEN UPPER(c.LEGAL_MIDDLE_NAME) LIKE :w1_prefix ESCAPE '\' THEN 600 ELSE 0 END
        + CASE WHEN UPPER(c.CLIENT_NUMBER) LIKE :w1_contains ESCAPE '\' THEN 500 ELSE 0 END
        + CASE WHEN UPPER(c.CLIENT_ACRONYM) LIKE :w1_contains ESCAPE '\' THEN 450 ELSE 0 END
        + CASE WHEN UPPER(c.CLIENT_NAME) LIKE :w1_contains ESCAPE '\' THEN 400 ELSE 0 END
        + CASE WHEN UPPER(c.LEGAL_FIRST_NAME) LIKE :w1_contains ESCAPE '\' THEN 350 ELSE 0 END
        + CASE WHEN UPPER(c.LEGAL_MIDDLE_NAME) LIKE :w1_contains ESCAPE '\' THEN 300 ELSE 0 END
        /* + same direct-match component for each additional word */
      )
      + (
        CASE
          WHEN :word_count >= 2 THEN
            CASE
              WHEN GREATEST(
                NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(c.LEGAL_FIRST_NAME), :w1_upper), 0),
                NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(c.CLIENT_NAME), :w1_upper), 0)
              ) >= 90 THEN
                GREATEST(
                  NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(c.LEGAL_FIRST_NAME), :w1_upper), 0),
                  NVL(UTL_MATCH.JARO_WINKLER_SIMILARITY(UPPER(c.CLIENT_NAME), :w1_upper), 0)
                )
              ELSE 0
            END
            /* + same gated GREATEST(...) contribution for each additional word */
          ELSE 0
        END
      )
      + (
        CASE
          WHEN :word_count >= 2
            AND UPPER(
              REGEXP_REPLACE(
                TRIM(
                  COALESCE(c.LEGAL_FIRST_NAME, '') || ' '
                  || COALESCE(c.LEGAL_MIDDLE_NAME, '') || ' '
                  || COALESCE(c.CLIENT_NAME, '')
                ),
                '[[:space:]]+',
                ' '
              )
            ) LIKE :phrase_contains ESCAPE '\'
          THEN 250
          ELSE 0
        END
      )
    ) AS match_score,
    CASE
      WHEN (
        UPPER(c.CLIENT_NUMBER) LIKE :w1_prefix ESCAPE '\'
        OR UPPER(c.CLIENT_ACRONYM) LIKE :w1_prefix ESCAPE '\'
        OR UPPER(c.CLIENT_NAME) LIKE :w1_prefix ESCAPE '\'
        OR UPPER(c.LEGAL_FIRST_NAME) LIKE :w1_prefix ESCAPE '\'
        OR UPPER(c.LEGAL_MIDDLE_NAME) LIKE :w1_prefix ESCAPE '\'
      )
      AND (
        /* same prefix-only term for :w2 */
      )
      /* AND same prefix-only term for each additional word */
      THEN 1
      ELSE 0
    END AS prefix_tier
  FROM THE.FOREST_CLIENT c
  WHERE ( /* per-word predicate for :w1 */ )
    AND ( /* per-word predicate for :w2 */ )
    -- Repeat AND (per-word predicate) for each additional word.
)
ORDER BY
  prefix_tier DESC,
  match_score DESC,
  CLIENT_NAME ASC,
  LEGAL_FIRST_NAME ASC,
  CLIENT_NUMBER ASC
OFFSET :offset ROWS FETCH NEXT :size ROWS ONLY;
```

Notes:

- `match_score` and `prefix_tier` are not in the outer projection (internal only).
- Count and data queries use the same per-word predicate.
- The data query binds `:phrase_contains` for every request; it only affects the
  result when `:word_count >= 2`.
- Pagination uses Oracle `OFFSET :offset ROWS FETCH NEXT :size ROWS ONLY`.
- `:offset` is computed by the application as `page * size` after validation.

## Oracle version and function

- Function: `UTL_MATCH.JARO_WINKLER_SIMILARITY(string1, string2)`, return scale `0-100`.
- Test target: Oracle Free 23.3 (`gvenzl/oracle-free:23.3-slim-faststart`,
  API Testcontainers setup).
- `UTL_MATCH.JARO_WINKLER_SIMILARITY` is documented in the Oracle Database 19c
  PL/SQL packages reference and is present in the 23.3 test image.
- The API's existing search queries already call this function. Production runs
  Oracle Database 19c. The generated statements were checked read-only on a 19c
  test database on 2026-12-18.

## Logging

The search value is never logged. Error responses log the HTTP method, path,
status, and exception class. The query string is not logged.

## Compatibility

- Existing `GET /api/clients/search` behaviour is unchanged.
- Existing `GET /api/clients/search/by` behaviour is unchanged.
- No status filter is applied; all client statuses are returned.
