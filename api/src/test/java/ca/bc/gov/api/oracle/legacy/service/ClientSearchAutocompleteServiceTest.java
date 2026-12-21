package ca.bc.gov.api.oracle.legacy.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import ca.bc.gov.api.oracle.legacy.dto.ClientPublicViewDto;
import ca.bc.gov.api.oracle.legacy.exception.InvalidSearchParameterException;
import ca.bc.gov.api.oracle.legacy.repository.ForestClientRepository;
import io.r2dbc.spi.Row;
import io.r2dbc.spi.RowMetadata;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BiFunction;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.r2dbc.core.R2dbcEntityTemplate;
import org.springframework.r2dbc.core.DatabaseClient;
import org.springframework.r2dbc.core.RowsFetchSpec;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

@ExtendWith(MockitoExtension.class)
@DisplayName("Unit Test | Client Search Service Autocomplete")
class ClientSearchAutocompleteServiceTest {

  @Mock
  private R2dbcEntityTemplate template;

  @Mock
  private ForestClientRepository forestClientRepository;

  @Mock
  private DatabaseClient databaseClient;

  @Mock
  private DatabaseClient.GenericExecuteSpec executeSpec;

  @Mock
  private RowsFetchSpec<Long> countFetchSpec;

  @Mock
  private RowsFetchSpec<ClientPublicViewDto> dataFetchSpec;

  @Mock
  private Row row;

  @Mock
  private RowMetadata rowMetadata;

  private final AtomicReference<BiFunction<Row, RowMetadata, ?>> rowMapper =
      new AtomicReference<>();

  private ClientSearchService service;

  @BeforeEach
  void setUp() {
    service = new ClientSearchService(template, forestClientRepository, databaseClient);
  }

  private void stubSqlExecution() {
    when(databaseClient.sql(anyString())).thenReturn(executeSpec);
    when(executeSpec.bind(anyString(), any())).thenReturn(executeSpec);
  }

  private BiFunction<Row, RowMetadata, ?> anyRowMapper() {
    return any();
  }

  @Test
  @DisplayName("Count returns zero for a null word list without SQL")
  void shouldReturnZeroCountForNullWords() {
    StepVerifier.create(service.countAutocomplete(null))
        .expectNext(0L)
        .verifyComplete();

    verifyNoInteractions(databaseClient);
  }

  @Test
  @DisplayName("Count drops blank tokens and returns zero without SQL")
  void shouldReturnZeroCountForBlankTokens() {
    StepVerifier.create(service.countAutocomplete(List.of(" ", "\t")))
        .expectNext(0L)
        .verifyComplete();

    verifyNoInteractions(databaseClient);
  }

  @Test
  @DisplayName("Count runs the count SQL and binds the word parameters")
  void shouldCountMatchingClients() {
    stubSqlExecution();
    when(executeSpec.map(anyRowMapper())).thenAnswer(invocation -> {
      rowMapper.set(invocation.getArgument(0));
      return countFetchSpec;
    });
    when(countFetchSpec.one()).thenAnswer(invocation -> Mono.defer(
        () -> Mono.just((Long) rowMapper.get().apply(row, rowMetadata))));
    when(row.get("TOTAL_COUNT")).thenReturn(5);

    StepVerifier.create(service.countAutocomplete(List.of("smith")))
        .expectNext(5L)
        .verifyComplete();

    verify(databaseClient).sql(contains("COUNT(*)"));
    verify(executeSpec).bind("word_count", 1);
    verify(executeSpec).bind("w1_prefix", "SMITH%");
    verify(executeSpec).bind("w1_contains", "%SMITH%");
    verify(executeSpec).bind("w1_upper", "SMITH");
  }

  @Test
  @DisplayName("Count fails on a non-numeric total instead of returning zero")
  void shouldFailCountOnNonNumericTotal() {
    stubSqlExecution();
    when(executeSpec.map(anyRowMapper())).thenAnswer(invocation -> {
      rowMapper.set(invocation.getArgument(0));
      return countFetchSpec;
    });
    when(countFetchSpec.one()).thenAnswer(invocation -> Mono.defer(
        () -> Mono.just((Long) rowMapper.get().apply(row, rowMetadata))));
    when(row.get("TOTAL_COUNT")).thenReturn("not-a-number");

    StepVerifier.create(service.countAutocomplete(List.of("smith")))
        .expectErrorSatisfies(error -> assertThat(error)
            .isInstanceOf(IllegalStateException.class)
            .hasMessage("Count query returned an invalid total"))
        .verify();
  }

  @Test
  @DisplayName("Count fails when the count row is missing")
  void shouldFailCountOnMissingRow() {
    stubSqlExecution();
    when(executeSpec.map(anyRowMapper())).thenAnswer(invocation -> countFetchSpec);
    when(countFetchSpec.one()).thenReturn(Mono.empty());

    StepVerifier.create(service.countAutocomplete(List.of("smith")))
        .expectErrorSatisfies(error -> assertThat(error)
            .isInstanceOf(IllegalStateException.class)
            .hasMessage("Count query returned no row"))
        .verify();
  }

  @Test
  @DisplayName("Search rejects a negative page")
  void shouldRejectNegativePage() {
    assertThatThrownBy(() -> service.searchAutocomplete(List.of("john"), -1, 10))
        .isInstanceOf(InvalidSearchParameterException.class)
        .satisfies(error -> assertThat(((InvalidSearchParameterException) error).getReason())
            .isEqualTo("Page must be zero or greater"));
  }

  @Test
  @DisplayName("Search rejects a size outside 1 to 100")
  void shouldRejectSizeOutOfBounds() {
    assertThatThrownBy(() -> service.searchAutocomplete(List.of("john"), 0, 0))
        .isInstanceOf(InvalidSearchParameterException.class);
    assertThatThrownBy(() -> service.searchAutocomplete(List.of("john"), 0, 101))
        .isInstanceOf(InvalidSearchParameterException.class);
  }

  @Test
  @DisplayName("Search returns empty without SQL when no tokens remain")
  void shouldReturnEmptyWithoutSqlForBlankTokens() {
    StepVerifier.create(service.searchAutocomplete(List.of(" ", ""), 0, 10))
        .verifyComplete();
    StepVerifier.create(service.searchAutocomplete(null, 0, 10))
        .verifyComplete();

    verifyNoInteractions(databaseClient);
  }

  @Test
  @DisplayName("Search maps exactly the seven public DTO fields")
  void shouldMapAutocompleteRow() {
    stubSqlExecution();
    when(executeSpec.map(anyRowMapper())).thenAnswer(invocation -> {
      rowMapper.set(invocation.getArgument(0));
      return dataFetchSpec;
    });
    when(dataFetchSpec.all()).thenAnswer(invocation -> Flux.defer(
        () -> Flux.just(
            (ClientPublicViewDto) rowMapper.get().apply(row, rowMetadata))));
    when(row.get("CLIENT_NUMBER", String.class)).thenReturn("00000272");
    when(row.get("CLIENT_NAME", String.class)).thenReturn("SMITH");
    when(row.get("LEGAL_FIRST_NAME", String.class)).thenReturn("JOHN");
    when(row.get("LEGAL_MIDDLE_NAME", String.class)).thenReturn(null);
    when(row.get("CLIENT_STATUS_CODE", String.class)).thenReturn("ACT");
    when(row.get("CLIENT_TYPE_CODE", String.class)).thenReturn("I");
    when(row.get("CLIENT_ACRONYM", String.class)).thenReturn(null);

    StepVerifier.create(service.searchAutocomplete(List.of("john"), 0, 10))
        .assertNext(dto -> {
          assertThat(dto.getClientNumber()).isEqualTo("00000272");
          assertThat(dto.getClientName()).isEqualTo("SMITH");
          assertThat(dto.getLegalFirstName()).isEqualTo("JOHN");
          assertThat(dto.getLegalMiddleName()).isNull();
          assertThat(dto.getClientStatusCode()).isEqualTo("ACT");
          assertThat(dto.getClientTypeCode()).isEqualTo("I");
          assertThat(dto.getAcronym()).isNull();
          assertThat(dto.getCount()).isNull();
        })
        .verifyComplete();

    verify(executeSpec).bind("word_count", 1);
    verify(executeSpec).bind("w1_prefix", "JOHN%");
    verify(executeSpec).bind("w1_contains", "%JOHN%");
    verify(executeSpec).bind("w1_upper", "JOHN");
    verify(executeSpec).bind("phrase_contains", "%JOHN%");
    verify(executeSpec).bind("offset", 0L);
    verify(executeSpec).bind("size", 10);
  }

  @Test
  @DisplayName("Search binds the collapsed phrase for multi-word values")
  void shouldBindPhraseForMultiWordSearch() {
    stubSqlExecution();
    when(executeSpec.map(anyRowMapper())).thenAnswer(invocation -> {
      rowMapper.set(invocation.getArgument(0));
      return dataFetchSpec;
    });
    when(dataFetchSpec.all()).thenReturn(Flux.empty());

    StepVerifier.create(service.searchAutocomplete(List.of("john", "smith"), 2, 5))
        .verifyComplete();

    verify(executeSpec).bind("word_count", 2);
    verify(executeSpec).bind("phrase_contains", "%JOHN SMITH%");
    verify(executeSpec).bind("offset", 10L);
    verify(executeSpec).bind("size", 5);
  }
}
