package ca.bc.gov.api.oracle.legacy.service;

import static org.springframework.data.relational.core.query.Criteria.where;

import ca.bc.gov.api.oracle.legacy.dto.ClientPublicViewDto;
import ca.bc.gov.api.oracle.legacy.dto.SearchNumberScoreProjection;
import ca.bc.gov.api.oracle.legacy.entity.ForestClientEntity;
import ca.bc.gov.api.oracle.legacy.exception.InvalidSearchParameterException;
import ca.bc.gov.api.oracle.legacy.repository.ClientAutocompleteSql;
import ca.bc.gov.api.oracle.legacy.repository.ForestClientRepository;
import ca.bc.gov.api.oracle.legacy.util.ClientMapper;
import io.r2dbc.spi.Row;
import io.r2dbc.spi.RowMetadata;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.r2dbc.core.R2dbcEntityTemplate;
import org.springframework.data.relational.core.query.Criteria;
import org.springframework.data.relational.core.query.Query;
import org.springframework.r2dbc.core.DatabaseClient;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/** Provides search operations for client records. */
@Service
@RequiredArgsConstructor
@Slf4j
public class ClientSearchService {

  private final R2dbcEntityTemplate template;
  private final ForestClientRepository forestClientRepository;
  private final DatabaseClient databaseClient;

  /**
   * Creates search criteria based on a list of client ids.
   *
   * @param ids the list of client ids to search for
   * @return the generated search criteria
   */
  public Criteria searchById(List<String> ids) {
    log.info("Searching for clients with ids {}", ids);

    Criteria queryCriteria = Criteria.empty();
    if (ids != null && !ids.isEmpty()) {
      queryCriteria = queryCriteria.and(where("clientNumber").in(ids));
    }
    return queryCriteria;
  }

  /**
   * Searches for clients using the provided query criteria.
   *
   * @param queryCriteria the criteria used to search for clients
   * @param page the page number of the clients to retrieve
   * @param size the number of clients to retrieve per page
   * @return a stream of matching clients
   */
  public Flux<ClientPublicViewDto> searchClientByQuery(
      Criteria queryCriteria, Integer page, Integer size) {
    Query searchQuery = Query.query(queryCriteria);

    log.info(
        "Searching for clients with query {} {}",
        queryCriteria,
        queryCriteria.isEmpty());

    if (queryCriteria.isEmpty()) {
      return Flux.empty();
    }

    return template
        .count(searchQuery, ForestClientEntity.class)
        .doOnNext(count -> log.info("Found {} clients", count))
        .flatMapMany(count ->
            template
                .select(
                    searchQuery
                        .with(PageRequest.of(page, size))
                        .sort(
                            Sort.by(Sort.Order.asc("clientNumber"))
                                .and(Sort.by(Sort.Order.asc("clientName")))),
                    ForestClientEntity.class)
                .map(ClientMapper::mapEntityToDto)
                .doOnNext(client -> client.setCount(count)))
        .doOnNext(client -> log.info("Found client with id {}", client.getClientNumber()));
  }

  /**
   * Constructs search criteria based on the provided client name, acronym, or number.
   *
   * @param name the name of the client to search for, or {@code null} if not specified
   * @param acronym the acronym of the client to search for, or {@code null} if not specified
   * @param number the unique number of the client to search for, or {@code null} if not specified
   * @param page the page number to retrieve
   * @param size the number of results to return
   * @return a {@link Mono} emitting the constructed {@link Criteria}
   * @implNote Input values are transformed to uppercase for case-insensitivity. The client number
   *     is validated using {@link #checkClientNumber(String)}. Repository results are mapped to a
   *     search criteria object.
   */
  public Mono<Criteria> searchByAcronymNameNumber(
      String name, String acronym, String number, int page, int size) {
    log.info(
        "Searching for clients with name {}, acronym {} or number {}",
        name,
        acronym,
        number);

    String searchName = StringUtils.isNotBlank(name) ? name.toUpperCase() : null;
    String searchAcronym = StringUtils.isNotBlank(acronym) ? acronym.toUpperCase() : null;
    String searchNumber = StringUtils.isNotBlank(number) ? checkClientNumber(number) : null;
    Pageable pageRequest = PageRequest.of(page, size);

    return forestClientRepository
        .searchNumberByNameAcronymNumber(
            searchName,
            searchAcronym,
            searchNumber,
            pageRequest.getOffset(),
            pageRequest.getPageSize())
        .map(SearchNumberScoreProjection::getClientNumber)
        .collectList()
        .map(this::searchById);
  }

  /**
   * Searches for clients based on the provided list of ids and an optional name filter.
   *
   * @param id a list of client ids to search for
   * @param name an optional name filter to refine results
   * @param page the page number to retrieve (0-based)
   * @param size the number of results per page
   * @return a stream of matching clients
   */
  public Flux<ClientPublicViewDto> searchByIdsAndName(
      List<String> id, String name, Integer page, Integer size) {
    log.info("Searching by ids {} and name {}, page: {}, size: {}", id, name, page, size);

    String searchName = StringUtils.isNotBlank(name) ? name.toUpperCase() : null;
    List<String> searchIds = !CollectionUtils.isEmpty(id) ? id : List.of();

    return forestClientRepository
        .searchByIdsAndName(searchIds, searchName, page * size.longValue(), size)
        .map(ClientMapper::mapEntityToDto);
  }

  /**
   * Normalizes a client number to the expected padded numeric format when possible.
   *
   * @param clientNumber the client number to normalize
   * @return the normalized client number, or the original value if parsing fails
   */
  private String checkClientNumber(String clientNumber) {
    if (StringUtils.isBlank(clientNumber)) {
      return clientNumber;
    }

    try {
      Integer parsed = Integer.parseInt(clientNumber);
      return String.format("%08d", parsed);
    } catch (NumberFormatException nfe) {
      return clientNumber;
    }
  }

  /**
   * Counts clients matching the autocomplete search words.
   *
   * @param words the normalized search words
   * @return the total number of matching clients
   */
  public Mono<Long> countAutocomplete(List<String> words) {
    List<String> tokens = words == null ? List.of() : words.stream()
        .filter(word -> !word.isBlank())
        .toList();
    if (tokens.isEmpty()) {
      return Mono.just(0L);
    }
    DatabaseClient.GenericExecuteSpec spec =
        databaseClient.sql(ClientAutocompleteSql.countSql(tokens.size()));
    spec = bindWordParams(spec, tokens);
    return spec
        .map((row, metadata) -> {
          Object value = row.get("TOTAL_COUNT");
          if (!(value instanceof Number number)) {
            throw new IllegalStateException("Count query returned an invalid total");
          }
          return number.longValue();
        })
        .one()
        .switchIfEmpty(Mono.error(new IllegalStateException("Count query returned no row")));
  }

  /**
   * Searches clients for autocomplete using relevance ranking and pagination.
   *
   * @param words the normalized search words
   * @param page the zero-based page number
   * @param size the maximum number of results per page
   * @return a stream of matching public client views
   */
  public Flux<ClientPublicViewDto> searchAutocomplete(List<String> words, int page, int size) {
    if (page < 0) {
      throw new InvalidSearchParameterException("Page must be zero or greater");
    }
    if (size < 1 || size > 100) {
      throw new InvalidSearchParameterException("Size must be between 1 and 100");
    }
    List<String> tokens = words == null ? List.of() : words.stream()
        .filter(word -> !word.isBlank())
        .toList();
    if (tokens.isEmpty()) {
      return Flux.empty();
    }
    DatabaseClient.GenericExecuteSpec spec =
        databaseClient.sql(ClientAutocompleteSql.dataSql(tokens.size()));
    spec = bindWordParams(spec, tokens);
    spec = spec.bind("phrase_contains", ClientAutocompleteSql.phrase(tokens));
    spec = spec.bind("offset", (long) page * size).bind("size", size);
    return spec.map(this::mapAutocompleteRow).all();
  }

  private DatabaseClient.GenericExecuteSpec bindWordParams(
      DatabaseClient.GenericExecuteSpec spec, List<String> words) {
    for (Map.Entry<String, Object> entry : ClientAutocompleteSql.wordBindings(words).entrySet()) {
      spec = spec.bind(entry.getKey(), entry.getValue());
    }
    return spec;
  }

  private ClientPublicViewDto mapAutocompleteRow(Row row, RowMetadata metadata) {
    return ClientPublicViewDto.builder()
        .clientNumber(row.get("CLIENT_NUMBER", String.class))
        .clientName(row.get("CLIENT_NAME", String.class))
        .legalFirstName(row.get("LEGAL_FIRST_NAME", String.class))
        .legalMiddleName(row.get("LEGAL_MIDDLE_NAME", String.class))
        .clientStatusCode(row.get("CLIENT_STATUS_CODE", String.class))
        .clientTypeCode(row.get("CLIENT_TYPE_CODE", String.class))
        .acronym(row.get("CLIENT_ACRONYM", String.class))
        .build();
  }
}
