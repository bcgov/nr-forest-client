package ca.bc.gov.api.oracle.legacy.controller;

import ca.bc.gov.api.oracle.legacy.ApplicationConstants;
import ca.bc.gov.api.oracle.legacy.dto.ClientPublicViewDto;
import ca.bc.gov.api.oracle.legacy.exception.InvalidSearchParameterException;
import ca.bc.gov.api.oracle.legacy.service.ClientSearchService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.headers.Header;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Flux;

/** Handles client search endpoints. */
@RestController
@Slf4j
@Tag(name = "Client Search API", description = "Deals with search on client data")
@RequestMapping(value = "/api/clients/search", produces = MediaType.APPLICATION_JSON_VALUE)
@RequiredArgsConstructor
public class ClientSearchController {

  private final ClientSearchService clientSearchService;

  /**
   * Searches for clients based on client ids and an optional name filter.
   *
   * @param page the zero-based page number, defaults to 0
   * @param size the number of results per page, defaults to 10
   * @param id the client ids to search for
   * @param name the optional name filter
   * @param serverResponse the HTTP response used to set the total-count header
   * @return a stream of matching clients
   */
  @GetMapping
  @Operation(
      summary = "Search for clients",
      description = "Search for clients based on the provided client IDs",
      tags = {"Client Search API"},
      responses = {
          @ApiResponse(
              responseCode = "200",
              description = "Successfully retrieved clients",
              content = @Content(
                  mediaType = MediaType.APPLICATION_JSON_VALUE,
                  array = @ArraySchema(
                      schema = @Schema(
                          name = "ClientView",
                          implementation = ClientPublicViewDto.class))
              ),
              headers = {
                  @Header(
                      name = ApplicationConstants.X_TOTAL_COUNT,
                      description = "Total number of records found")
              })
      })
  public Flux<ClientPublicViewDto> searchClients(
      @Parameter(description = "The zero-based page number, defaults to 0", example = "0")
      @RequestParam(value = "page", required = false, defaultValue = "0")
      Integer page,
      @Parameter(
          description = "The amount of data to be returned per page, defaults to 10",
          example = "10")
      @RequestParam(value = "size", required = false, defaultValue = "10")
      Integer size,
      @Parameter(description = "Id of the client you're searching", example = "00000001")
      @RequestParam(value = "id")
      List<String> id,
      @Parameter(description = "Name of the client you want to filter by", example = "BOND")
      @RequestParam(value = "name", required = false)
      String name,
      ServerHttpResponse serverResponse) {
    log.info("Searching for clients with ids {}", id);
    return clientSearchService
        .searchByIdsAndName(id, name, page, size)
        .doOnNext(client -> log.info("Found client with id {}", client.getClientNumber()))
        .switchOnFirst((signal, flux) -> {
          if (signal.hasValue()) {
            ClientPublicViewDto first = signal.get();
            serverResponse
                .getHeaders()
                .putIfAbsent(
                    ApplicationConstants.X_TOTAL_COUNT,
                    List.of(first.getCount() != null ? first.getCount().toString() : "0"));
          }
          return flux;
        });
  }

  /**
   * Searches for clients using fuzzy matching on name, acronym, and number values.
   *
   * @param page the zero-based page number, defaults to 0
   * @param size the number of results per page, defaults to 10
   * @param name the optional client name filter
   * @param acronym the optional client acronym filter
   * @param number the optional client number filter
   * @param serverResponse the HTTP response used to set the total-count header
   * @return a stream of matching clients
   */
  @GetMapping("/by")
  @Operation(
      summary = "Search for clients",
      description = """
          Search for clients based on the provided parameters.
          It uses a fuzzy match to search for the client name.
          The cutout for the fuzzy match is 0.8. The search is case insensitive.""",
      tags = {"Client Search API"},
      responses = {
          @ApiResponse(
              responseCode = "200",
              description = "Successfully retrieved clients",
              content = @Content(
                  mediaType = MediaType.APPLICATION_JSON_VALUE,
                  array = @ArraySchema(
                      schema = @Schema(
                          name = "ClientView",
                          implementation = ClientPublicViewDto.class))
              ),
              headers = {
                  @Header(
                      name = ApplicationConstants.X_TOTAL_COUNT,
                      description = "Total number of records found")
              })
      })
  public Flux<ClientPublicViewDto> searchByAcronymNameNumber(
      @RequestParam(value = "page", required = false, defaultValue = "0") Integer page,
      @RequestParam(value = "size", required = false, defaultValue = "10") Integer size,
      @RequestParam(value = "name", required = false) String name,
      @RequestParam(value = "acronym", required = false) String acronym,
      @RequestParam(value = "number", required = false) String number,
      ServerHttpResponse serverResponse) {
    log.info(
        "Searching for clients with name='{}', acronym='{}', number='{}'",
        name,
        acronym,
        number);

    return clientSearchService
        .searchByAcronymNameNumber(name, acronym, number, page, size)
        .flatMapMany(criteria -> clientSearchService.searchClientByQuery(criteria, 0, size))
        .switchOnFirst((signal, flux) -> {
          if (signal.hasValue()) {
            ClientPublicViewDto first = signal.get();
            serverResponse
                .getHeaders()
                .putIfAbsent(
                    ApplicationConstants.X_TOTAL_COUNT,
                    List.of(first.getCount() != null ? first.getCount().toString() : "0"));
          }
          return flux;
        });
  }

  /**
   * Searches for clients using autocomplete matching and relevance ranking.
   *
   * @param value the trimmed search value
   * @param page the zero-based page number, defaults to 0
   * @param size the number of results per page, defaults to 10
   * @param serverResponse the HTTP response used to set the total-count header
   * @return a stream of matching clients
   */
  @GetMapping("/autocomplete")
  @Operation(
      summary = "Search for clients by autocomplete value",
      description = """
          Autocomplete search for clients using a typed value. The value is trimmed and
          leading, trailing, and repeated whitespace is ignored. Every typed word must
          match a searchable client field by prefix or contains; two-or-more-word queries
          also allow fuzzy matching on first name and client name. Clients of all statuses
          are returned; no status filter exists. The response is a JSON array of the
          public client view; an empty result returns 200 OK with an empty array. The
          internal relevance score and prefix tier are used for ordering only and are not
          returned.""",
      tags = {"Client Search API"},
      responses = {
          @ApiResponse(
              responseCode = "200",
              description = "A JSON array of matching public client views; "
                  + "an empty result returns an empty array",
              content = @Content(
                  mediaType = MediaType.APPLICATION_JSON_VALUE,
                  array = @ArraySchema(
                      schema = @Schema(
                          name = "ClientView",
                          implementation = ClientPublicViewDto.class))
              ),
              headers = {
                  @Header(
                      name = ApplicationConstants.X_TOTAL_COUNT,
                      description = "Total number of matching clients across all pages")
              }),
          @ApiResponse(
              responseCode = "400",
              description = "Invalid search parameters: a blank, over-length, or "
                  + "over-word-count value, a negative page, or a size outside 1..100")
      })
  public Flux<ClientPublicViewDto> autocompleteClients(
      @Parameter(
          description = """
              The autocomplete search value. It is trimmed, and leading, trailing, and
              repeated whitespace is ignored. Punctuation such as commas and periods also
              separates words. A value over 100 code points or over 10 words returns
              400 Bad Request. The characters %, _, and \\ are treated as literal
              characters, not as LIKE wildcards.""",
          example = "joh")
      @RequestParam(value = "value")
      String value,
      @Parameter(
          description = "The zero-based page number, defaults to 0. An out-of-range page "
              + "returns an empty array with the true total in X-Total-Count",
          example = "0")
      @RequestParam(value = "page", required = false, defaultValue = "0")
      Integer page,
      @Parameter(
          description = "The amount of data to be returned per page, 1..100, defaults to 10. "
              + "A value outside 1..100 returns 400 Bad Request",
          example = "10")
      @RequestParam(value = "size", required = false, defaultValue = "10")
      Integer size,
      ServerHttpResponse serverResponse) {
    String normalizedValue = value == null ? "" : value.trim();
    if (normalizedValue.isBlank()) {
      throw new InvalidSearchParameterException("Search value must not be blank");
    }
    if (page == null || page < 0) {
      throw new InvalidSearchParameterException("Page must be zero or greater");
    }
    if (size == null || size < 1 || size > 100) {
      throw new InvalidSearchParameterException("Size must be between 1 and 100");
    }
    if (normalizedValue.codePointCount(0, normalizedValue.length()) > 100) {
      throw new InvalidSearchParameterException("Search value must be 100 characters or fewer");
    }
    List<String> words = words(normalizedValue);
    if (words.size() > 10) {
      throw new InvalidSearchParameterException("Search value must have 10 words or fewer");
    }

    return clientSearchService
        .countAutocomplete(words)
        .flatMapMany(total -> {
          serverResponse
              .getHeaders()
              .set(ApplicationConstants.X_TOTAL_COUNT, String.valueOf(total));
          if (total == 0 || (long) page * size >= total) {
            return Flux.empty();
          }
          return clientSearchService.searchAutocomplete(words, page, size);
        });
  }

  /** Characters treated as word separators in addition to ASCII whitespace. */
  private static final String SEPARATOR_MARKS = ",.;:!?\"“”";

  private static List<String> words(String value) {
    if (value == null || value.isBlank()) {
      return List.of();
    }
    String spaced = value.trim();
    for (int index = 0; index < SEPARATOR_MARKS.length(); index++) {
      spaced = spaced.replace(SEPARATOR_MARKS.charAt(index), ' ');
    }
    // "Smith, John" matches per word (SMITH on the client name, JOHN on the first
    // name); the composed-name bonus still requires the first-middle-surname order.
    String trimmed = spaced.trim();
    if (trimmed.isEmpty()) {
      return List.of();
    }
    return List.of(trimmed.split("\\s+"));
  }
}
