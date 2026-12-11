package ca.bc.gov.app.service.bcregistry;

import static ca.bc.gov.app.ApplicationConstant.BUSINESS_SUMMARY_FILING_HISTORY;

import ca.bc.gov.app.ApplicationConstant;
import ca.bc.gov.app.dto.bcregistry.BcRegistryAddressDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryAlternateNameDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryBusinessAdressesDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryBusinessDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryDocumentDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryDocumentRequestDocumentDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryDocumentRequestResponseDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryExceptionMessageDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetPartyDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetRequestBodyDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetRequestQueryDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetResponseDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetSearchResultEntryDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetSearchResultsDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryOfficerDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryOfficesDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryPartyDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryRoleDto;
import ca.bc.gov.app.exception.BadRequestException;
import ca.bc.gov.app.exception.InvalidAccessTokenException;
import ca.bc.gov.app.exception.NoClientDataFound;
import ca.bc.gov.app.exception.UnexpectedErrorException;
import ca.bc.gov.app.util.ClientMapper;
import io.micrometer.observation.ObservationRegistry;
import io.micrometer.observation.annotation.Observed;
import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.BooleanUtils;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.observability.micrometer.Micrometer;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import tools.jackson.databind.ObjectMapper;

/** Service that queries the BC Registry for business and document information. */
@Slf4j
@Service
@Observed
public class BcRegistryService {

  /** Micrometer tag value identifying which registry WebClient produced a timer sample. */
  private static final String TAG_CLIENT = "client";

  /**
   * Backoff before the single retry allowed for a connection-level failure. Long enough for the
   * pool to drop the dead socket and dial a fresh one, short enough to stay inside the fast
   * client's five second budget.
   */
  private static final Duration CONNECT_RETRY_BACKOFF = Duration.ofMillis(200);

  /**
   * Worst-case wait the good-standing race allows the document round trip. Healthy calls answer in
   * ~2s (doc-request ~1.0s + doc-get ~0.9s); this bounds the pathological minutes-scale case so the
   * endpoint cannot hang, after which the branch is isolated to an empty completion.
   */
  private static final Duration DOCUMENT_RACE_BUDGET = Duration.ofSeconds(45);

  private final WebClient bcRegistryApi;
  private final WebClient bcRegistryFastApi;
  private final ObservationRegistry registry;
  private final ObjectMapper objectMapper;

  /** Creates the service with the BC Registry web clients. */
  public BcRegistryService(
      @Qualifier("bcRegistryApi") WebClient bcRegistryApi,
      @Qualifier("bcRegistryFastApi") WebClient bcRegistryFastApi,
      ObservationRegistry registry,
      ObjectMapper objectMapper) {
    this.bcRegistryApi = bcRegistryApi;
    this.bcRegistryFastApi = bcRegistryFastApi;
    this.registry = registry;
    this.objectMapper = objectMapper;
  }

  /**
   * Resolves the bean name of a registry client for log and metric attribution.
   *
   * @param client the WebClient instance used for the call
   * @return "bcRegistryApi" or "bcRegistryFastApi"
   */
  private String clientName(WebClient client) {
    return client == bcRegistryApi ? "bcRegistryApi" : "bcRegistryFastApi";
  }

  /**
   * Replays an idempotent BC Registry call once when it failed before a request was ever delivered:
   * connection refused, connect timeout, DNS failure or unroutable host. A read/response timeout,
   * an HTTP error status or any other failure passes through untouched, so a slow but living
   * upstream is never re-loaded and a completed request is never duplicated.
   *
   * <p>Package-private and static so {@code BcRegistryServiceRetryTest} can assert the replay count
   * and error identity against a synthetic publisher: WireMock can only fail a call after the
   * connection exists, so a pre-connect failure cannot be produced through the stubbed client.
   *
   * <p>Written as an explicit re-subscribe rather than {@code Retry.max(1).filter(...)}: once the
   * retry budget is spent, reactor 3.9.0 terminates with {@code RetryExhaustedException} instead of
   * the original cause (verified on 3.9.0), which would turn the 502 Bad Gateway that {@code
   * GlobalErrorController} derives from {@code WebClientRequestException} into an unqualified 500.
   * Re-subscribing by hand propagates the original error untouched.
   *
   * @param <T> the emitted type
   * @param call the assembled call, re-subscribed at most once
   * @return the call, with a single connection-level retry attached
   */
  static <T> Flux<T> retryOnceOnConnectFailure(Flux<T> call) {
    return Flux.defer(
        () -> {
          AtomicBoolean replayed = new AtomicBoolean();
          return call.onErrorResume(
              error -> {
                if (replayed.getAndSet(true) || !isConnectLevelFailure(error)) {
                  return Mono.error(error);
                }
                log.warn(
                    "Retrying BC Registry call after connection failure: {}", error.toString());
                return Mono.delay(CONNECT_RETRY_BACKOFF).thenMany(call);
              });
        });
  }

  /**
   * Replays an idempotent BC Registry call once after a connection-level failure. See {@link
   * #retryOnceOnConnectFailure(Flux)} for the safety rules that decide which failures qualify.
   *
   * @param <T> the emitted type
   * @param call the assembled call, re-subscribed at most once
   * @return the call, with a single connection-level retry attached
   */
  static <T> Mono<T> retryOnceOnConnectFailure(Mono<T> call) {
    return Mono.defer(
        () -> {
          AtomicBoolean replayed = new AtomicBoolean();
          return call.onErrorResume(
              error -> {
                if (replayed.getAndSet(true) || !isConnectLevelFailure(error)) {
                  return Mono.error(error);
                }
                log.warn(
                    "Retrying BC Registry call after connection failure: {}", error.toString());
                return Mono.delay(CONNECT_RETRY_BACKOFF).then(call);
              });
        });
  }

  /**
   * Detects failures where no request reached BC Registry, i.e. the only failures safe to replay.
   * The two netty timeout types separate exactly the way this needs: a connect timeout is {@code
   * io.netty.channel.ConnectTimeoutException}, a subclass of {@link ConnectException}, so it is
   * replayed, while a read timeout is {@code io.netty.handler.timeout.ReadTimeoutException}, which
   * extends netty's own {@code TimeoutException} and is not a {@code ConnectException}. A
   * slow-but-living upstream is therefore never hammered with replays.
   *
   * @param failure the error to classify
   * @return true when replaying the request cannot duplicate server-side work
   */
  static boolean isConnectLevelFailure(Throwable failure) {
    for (Throwable cause = failure;
        cause != null && cause != cause.getCause();
        cause = cause.getCause()) {
      if (cause instanceof ConnectException
          || cause instanceof UnknownHostException
          || cause instanceof NoRouteToHostException) {
        return true;
      }
    }
    return false;
  }

  /**
   * Searches the BC Registry API for {@link BcRegistryFacetSearchResultEntryDto} instances matching
   * the given value.
   *
   * @param name the name value to search for
   * @param identifier the identifier value to search for
   * @return a {@link Flux} of matching {@link BcRegistryFacetSearchResultEntryDto} instances
   * @throws NoClientDataFound if no matching data is found
   * @throws InvalidAccessTokenException if the access token is invalid or expired
   */
  public Flux<BcRegistryFacetSearchResultEntryDto> searchByFacets(String name, String identifier) {
    return searchByFacets(bcRegistryApi, name, identifier);
  }

  private Flux<BcRegistryFacetSearchResultEntryDto> searchByFacets(
      WebClient client, String name, String identifier) {
    String clientName = clientName(client);
    long startNanos = System.nanoTime();
    log.info("Searching BC Registry for {}", Objects.toString(name, identifier));
    return client
        .post()
        .uri("/registry-search/api/v2/search/businesses")
        .body(
            BodyInserters.fromValue(
                new BcRegistryFacetRequestBodyDto(
                    new BcRegistryFacetRequestQueryDto(
                        Objects.toString(name, identifier), name, identifier),
                    Map.of("status", List.of("ACTIVE")),
                    100,
                    0)))
        .accept(MediaType.APPLICATION_JSON)
        .retrieve()
        // handle different HTTP error codes
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(401)),
            exception -> Mono.error(new InvalidAccessTokenException()))
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(400)),
            exception ->
                exception
                    .bodyToMono(String.class)
                    .defaultIfEmpty(StringUtils.EMPTY)
                    .flatMap(
                        rawBody -> {
                          String message = extractErrorMessage(rawBody);
                          return Mono.error(new BadRequestException(message));
                        }))
        .onStatus(
            HttpStatusCode::isError,
            exception ->
                exception
                    .bodyToMono(String.class)
                    .defaultIfEmpty(StringUtils.EMPTY)
                    .flatMap(
                        rawBody ->
                            Mono.error(
                                new UnexpectedErrorException(
                                    exception.statusCode().value(),
                                    buildUnexpectedMessage(
                                        exception.statusCode().value(), rawBody)))))
        .bodyToMono(String.class)
        .doFinally(
            signal ->
                log.info(
                    "BC Registry facet call done client={} lookup={} signal={} elapsedMs={}",
                    clientName,
                    Objects.toString(name, identifier),
                    signal,
                    (System.nanoTime() - startNanos) / 1_000_000))
        .name(ApplicationConstant.REQUEST_BCREGISTRY)
        .tag("kind", "facet")
        .tag(TAG_CLIENT, clientName)
        .tap(Micrometer.observation(registry))
        .flatMapMany(
            json -> {
              try {
                BcRegistryFacetResponseDto dto =
                    objectMapper.readValue(json, BcRegistryFacetResponseDto.class);
                List<BcRegistryFacetSearchResultEntryDto> results =
                    Optional.ofNullable(dto)
                        .map(BcRegistryFacetResponseDto::searchResults)
                        .map(BcRegistryFacetSearchResultsDto::results)
                        .orElse(List.of());
                return Flux.fromIterable(results);
              } catch (Exception e) {
                log.error("Failed to parse BC Registry facet JSON", e);
                return Flux.error(
                    new UnexpectedErrorException(
                        500, "Failed to parse BC Registry JSON: " + e.getMessage()));
              }
            })
        .filter(entry -> "active".equalsIgnoreCase(entry.status()))
        .doOnNext(
            content ->
                log.info(
                    "Found entry on BC Registry [{}] {}", content.identifier(), content.name()))
        // The v2 search is a pure, read-only lookup, so replaying it once is safe even though
        // the transport is a POST. Only connect-level failures are replayed.
        .transform(BcRegistryService::retryOnceOnConnectFailure);
  }

  /**
   * Races both BC Registry sources for the good-standing indicator and returns whichever answers
   * first, so a slow source never adds to the user's wait.
   *
   * <p>Live measurements over 1,000 v2-search results show {@code goodStanding} present for BC and
   * A legal types (answered in ~0.3s) and absent for SP/GP/LL/LP/S/C/XP, which need the document
   * round trip (~1.9s: doc-request ~1.0s + doc-get ~0.9s). Because the field is missing rather than
   * wrong, the two sources are independent answers and not a primary/backup pair: firing them
   * concurrently keeps BC/A lookups at facet latency while SP/GP/LL resolve at document latency.
   * Whichever branch answers first wins and the other is cancelled, so a facet hit costs the caller
   * nothing even though a document request may already be in flight.
   *
   * <p>The branches race through {@code Flux.merge(...).next()} rather than {@link
   * Mono#firstWithValue}: measured on reactor 3.9.0, {@code firstWithValue} ends with a {@code
   * CompositeException} of {@code NoSuchElementException} when every source completes empty, which
   * would surface as an error instead of the contract's "" unknown value. {@code merge} has the
   * race semantics this needs: a facet branch that completes empty does not short-circuit the
   * document branch, the first value wins, and both-empty completes empty.
   *
   * <p>The document round trip runs on the shared {@code bcRegistryApi} client, not the fast one.
   * Healthy timings are doc-request ~1.0s plus doc-get ~0.9s, but production document requests have
   * been observed taking minutes, which exceeds the fast client's five second budget and would make
   * every SP/GP/LL lookup time out. It is additionally bounded by {@link #DOCUMENT_RACE_BUDGET} so
   * a hung round trip cannot hold the endpoint open.
   *
   * <p>Each branch converts its own failures into an empty completion, so a facet outage cannot
   * kill the document answer and vice versa. Nothing propagates out of this method except {@link
   * InvalidAccessTokenException} (see {@link #isolateFailure}): good standing is advisory, and the
   * "registries down" signal the e2e suite asserts on comes from the wizard name-search endpoints
   * rather than this one, so degrading to "" keeps the summary panel usable while the error-level
   * cause-chain log still shows ops the outage. The public contract is unchanged: "Y", "N", or ""
   * when unknown.
   *
   * @param identifier the business identifier (registry company type code + registration number)
   * @return a {@link Mono} emitting "Y", "N", or an empty string when the value is unknown
   */
  public Mono<String> getGoodStanding(String identifier) {
    AtomicReference<Throwable> facetFailure = new AtomicReference<>();
    AtomicReference<Throwable> documentFailure = new AtomicReference<>();

    Mono<String> fromFacet =
        isolateFailure(
            searchByFacets(bcRegistryFastApi, null, identifier)
                .next()
                .flatMap(entry -> toStanding(entry.goodStanding())),
            "facet",
            identifier,
            facetFailure);

    Mono<String> fromDocument =
        isolateFailure(
            requestDocumentData(bcRegistryApi, identifier)
                .next()
                .timeout(DOCUMENT_RACE_BUDGET)
                .flatMap(
                    document ->
                        Optional.ofNullable(document)
                            .map(BcRegistryDocumentDto::business)
                            .map(business -> toStanding(business.goodStanding()))
                            .orElseGet(Mono::empty)),
            "document",
            identifier,
            documentFailure);

    return Flux.merge(fromFacet, fromDocument)
        .next()
        .switchIfEmpty(
            Mono.defer(
                () ->
                    Mono.just(
                        unknownStanding(identifier, facetFailure.get(), documentFailure.get()))))
        .name(ApplicationConstant.REQUEST_BCREGISTRY)
        .tag("kind", "standing")
        // Not a single-client timer: the facet leg runs on the fast client and the document leg on
        // the shared one, so the sample is attributed to the race itself.
        .tag(TAG_CLIENT, "race")
        .tap(Micrometer.observation(registry));
  }

  /**
   * Maps a nullable good-standing flag to its contract value, completing empty when the source did
   * not report one so that the other branch of the race still gets to answer.
   *
   * @param goodStanding the flag as reported by BC Registry, may be null
   * @return "Y" or "N", or empty when unknown
   */
  private Mono<String> toStanding(Boolean goodStanding) {
    return goodStanding == null
        ? Mono.empty()
        : Mono.just(BooleanUtils.toString(goodStanding, "Y", "N", StringUtils.EMPTY));
  }

  /**
   * Converts a branch failure into an empty completion so it cannot abort the sibling branch, and
   * records it for the caller's error-level log.
   *
   * <p>{@link InvalidAccessTokenException} is the one error allowed through: an unauthenticated
   * call is a systemic failure rather than an unknown answer, and every other BC Registry path
   * surfaces it as 401. Connection-level and unexpected failures are isolated here; good standing
   * is advisory, so a registries outage degrades to "" instead of a 502 on the client summary.
   *
   * @param <T> the branch's emitted type
   * @param branch the branch publisher
   * @param source the branch label used in logs
   * @param identifier the business identifier, for operator correlation
   * @param failure the holder that records the isolated error
   * @return the branch, emptied of recoverable failures
   */
  private <T> Mono<T> isolateFailure(
      Mono<T> branch, String source, String identifier, AtomicReference<Throwable> failure) {
    return branch.onErrorResume(
        error -> {
          if (error instanceof InvalidAccessTokenException) {
            return Mono.error(error);
          }
          failure.set(error);
          // Logged with the throwable so the cause chain (DNS vs TCP vs TLS vs read) is visible
          // even
          // when the sibling branch still wins the race and the caller sees a normal "Y"/"N".
          log.warn("BC Registry {} branch failed for {}", source, identifier, error);
          return Mono.<T>empty();
        });
  }

  /**
   * Builds the unknown answer and tells operations whether the sources declined to answer or were
   * unreachable, which is the distinction the "Y"/"N"/"" contract cannot carry.
   *
   * @param identifier the business identifier
   * @param facetFailure the error isolated from the facet branch, may be null
   * @param documentFailure the error isolated from the document branch, may be null
   * @return the empty-string unknown indicator
   */
  private String unknownStanding(
      String identifier, Throwable facetFailure, Throwable documentFailure) {
    if (facetFailure == null && documentFailure == null) {
      // Both sources answered and neither reported a goodStanding field: legitimately unknown.
      log.info("BC Registry reported no good standing value for {}", identifier);
    } else if (facetFailure != null && documentFailure != null) {
      // ERROR here means "we could not ask", not "there is no answer". isolateFailure already
      // logged both stacks; the message names the second error so one lookup explains the outage.
      log.error(
          "BC Registry good standing unknown for {} because both branches failed documentError={}",
          identifier,
          documentFailure,
          facetFailure);
    } else {
      log.warn(
          "BC Registry good standing unknown for {} with one failed branch facetError={} "
              + "documentError={}",
          identifier,
          facetFailure == null ? "none" : facetFailure.toString(),
          documentFailure == null ? "none" : documentFailure.toString());
    }
    return StringUtils.EMPTY;
  }

  /**
   * Sends a request to retrieve the document data for a given value using the BC Registry API. The
   * method returns a Flux of {@link BcRegistryDocumentDto}, which represents the document data.
   *
   * @param value the value used to identify the document data
   * @return a Flux of {@link BcRegistryDocumentDto} representing the requested document data
   * @throws NoClientDataFound if the API responds with a 404 status code indicating that no data
   *     was found for the given value
   * @throws InvalidAccessTokenException if the API responds with a 401 status code indicating that
   *     the access token used for the request is invalid
   */
  public Flux<BcRegistryDocumentDto> requestDocumentData(String value) {
    return requestDocumentData(bcRegistryApi, value);
  }

  private Flux<BcRegistryDocumentDto> requestDocumentData(WebClient client, String value) {
    String clientName = clientName(client);
    long startNanos = System.nanoTime();
    log.info("Requesting document for {}", value);
    return client
        .post()
        .uri(
            "/registry-search/api/v1/businesses/{identifier}/documents/requests",
            Map.of("identifier", value))
        .accept(MediaType.APPLICATION_JSON)
        .body(BodyInserters.fromValue(BUSINESS_SUMMARY_FILING_HISTORY))
        .retrieve()
        // handle different HTTP error codes
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(404)),
            exception -> Mono.error(new NoClientDataFound(value)))
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(401)),
            exception -> Mono.error(new InvalidAccessTokenException()))
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(400)),
            exception ->
                exception
                    .bodyToMono(String.class)
                    .defaultIfEmpty(StringUtils.EMPTY)
                    .flatMap(
                        rawBody -> {
                          String message = extractRootCauseOrMessage(rawBody);
                          log.error("Error while requesting data for {} -- {}", value, message);
                          if (StringUtils.defaultString(message)
                              .toLowerCase(Locale.ROOT)
                              .contains("not found")) {
                            return Mono.error(new NoClientDataFound(value));
                          }
                          return Mono.error(new InvalidAccessTokenException());
                        }))
        .onStatus(
            HttpStatusCode::isError,
            exception ->
                exception
                    .bodyToMono(String.class)
                    .defaultIfEmpty(StringUtils.EMPTY)
                    .flatMap(
                        rawBody ->
                            Mono.error(
                                new UnexpectedErrorException(
                                    exception.statusCode().value(),
                                    buildUnexpectedMessage(
                                        exception.statusCode().value(), rawBody)))))
        .bodyToMono(BcRegistryDocumentRequestResponseDto.class)
        .doFinally(
            signal ->
                log.info(
                    "BC Registry document-request done client={} id={} signal={} elapsedMs={}",
                    clientName,
                    value,
                    signal,
                    (System.nanoTime() - startNanos) / 1_000_000))
        .name(ApplicationConstant.REQUEST_BCREGISTRY)
        .tag("kind", "docreq")
        .tag(TAG_CLIENT, clientName)
        .tap(Micrometer.observation(registry))
        // No connection retry here: this POST creates a paid document-access request
        // server-side, so replaying it after an ambiguous failure can issue a second billable
        // request. Only the read-only search and document GET calls are replayed.
        // A 200 whose payload omits "documents" (or sends it as null) decodes to a null list,
        // and flatMapIterable throws on null: that bare NPE escapes the NoClientDataFound
        // fallback below and reaches the caller as a 500. Treat it as "no documents issued".
        .flatMapIterable(response -> Optional.ofNullable(response.documents()).orElse(List.of()))
        .doOnNext(entry -> log.info("Found document entry for {}", value))
        .mapNotNull(BcRegistryDocumentRequestDocumentDto::documentKey)
        .flatMap(documentKey -> getDocumentData(client, value, documentKey))
        // This will try to load the standing and business data for entries with no documents
        .onErrorResume(
            NoClientDataFound.class,
            exception -> searchByFacets(client, null, value).next().map(this::buildDocumentData));
  }

  private Mono<BcRegistryDocumentDto> getDocumentData(
      WebClient client, String identifier, String documentKey) {
    String clientName = clientName(client);
    long startNanos = System.nanoTime();
    log.info("Requesting document details for {}", identifier);
    return client
        .get()
        .uri(
            "/registry-search/api/v1/businesses/{identifier}/documents/{documentKey}",
            Map.of("identifier", identifier, "documentKey", documentKey))
        .accept(MediaType.APPLICATION_JSON)
        .retrieve()
        // handle different HTTP error codes
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(404)),
            exception -> Mono.error(new NoClientDataFound(identifier)))
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(401)),
            exception -> Mono.error(new InvalidAccessTokenException()))
        .onStatus(
            statusCode -> statusCode.isSameCodeAs(HttpStatusCode.valueOf(400)),
            exception -> Mono.error(new InvalidAccessTokenException()))
        .onStatus(
            HttpStatusCode::isError,
            exception ->
                exception
                    .bodyToMono(String.class)
                    .defaultIfEmpty(StringUtils.EMPTY)
                    .flatMap(
                        rawBody ->
                            Mono.error(
                                new UnexpectedErrorException(
                                    exception.statusCode().value(),
                                    buildUnexpectedMessage(
                                        exception.statusCode().value(), rawBody)))))
        .bodyToMono(String.class)
        .doFinally(
            signal ->
                log.info(
                    "BC Registry document-get done client={} id={} signal={} elapsedMs={}",
                    clientName,
                    identifier,
                    signal,
                    (System.nanoTime() - startNanos) / 1_000_000))
        .name(ApplicationConstant.REQUEST_BCREGISTRY)
        .tag("kind", "docget")
        .tag(TAG_CLIENT, clientName)
        .tap(Micrometer.observation(registry))
        .flatMap(
            json -> {
              try {
                return Mono.just(objectMapper.readValue(json, BcRegistryDocumentDto.class));
              } catch (Exception e) {
                log.error(
                    "Failed to parse BC Registry document JSON for {} / {}: {}",
                    identifier,
                    documentKey,
                    e.toString(),
                    e);
                // Signal NoClientDataFound so the outer requestDocumentData's
                // onErrorResume(NoClientDataFound.class, ...) fallback kicks in
                // and builds the document from the facet search instead.
                return Mono.error(new NoClientDataFound(identifier));
              }
            })
        .doOnNext(
            document -> {
              String legalName =
                  Optional.ofNullable(document)
                      .map(BcRegistryDocumentDto::business)
                      .map(BcRegistryBusinessDto::legalName)
                      .orElse("<unknown>");
              log.info("Document loaded for {} as {}", identifier, legalName);
            })
        // Fetching a document by key is read-only and idempotent, so a call that never got a
        // connection back is worth one replay; anything else passes straight through.
        .transform(BcRegistryService::retryOnceOnConnectFailure);
  }

  private BcRegistryDocumentDto buildDocumentData(BcRegistryFacetSearchResultEntryDto facet) {

    log.debug("buildDocumentData invoked for facet: {}", facet.identifier());
    // We have no address data in the facet, so we'll just create empty address objects
    BcRegistryAddressDto address =
        new BcRegistryAddressDto(null, null, null, null, null, null, null, null);

    // We build the alternate name that's being used down the line
    BcRegistryAlternateNameDto alternateName =
        new BcRegistryAlternateNameDto(
            facet.legalType(), facet.identifier(), facet.name(), null, null);

    // We can have the parties value, so we will build the parties list
    List<BcRegistryPartyDto> parties = new ArrayList<>();

    // and we fill it with the parties from facet
    if (!CollectionUtils.isEmpty(facet.parties())) {
      facet.parties().stream()
          .map(this::buildBcRegistryPartyDto)
          .filter(Objects::nonNull)
          .forEachOrdered(parties::add);
    }

    BcRegistryBusinessDto business =
        new BcRegistryBusinessDto(
            List.of(alternateName),
            facet.goodStanding(),
            false,
            false,
            false,
            facet.identifier(),
            facet.name(),
            facet.legalType(),
            facet.status(),
            null);

    return new BcRegistryDocumentDto(
        business,
        new BcRegistryOfficesDto(new BcRegistryBusinessAdressesDto(address, address)),
        parties);
  }

  private BcRegistryPartyDto buildBcRegistryPartyDto(BcRegistryFacetPartyDto party) {

    List<BcRegistryRoleDto> roles =
        Optional.ofNullable(party.partyRoles())
            .map(
                partyRoles ->
                    partyRoles.stream()
                        .map(StringUtils::capitalize)
                        .map(role -> new BcRegistryRoleDto(null, null, role))
                        .toList())
            .orElse(List.of());

    Map<String, String> naming = ClientMapper.parseName(party.partyName(), "BCREGISTRY");

    return new BcRegistryPartyDto(
        null,
        null,
        new BcRegistryOfficerDto(
            null,
            naming.get("firstName"),
            naming.get("lastName"),
            null,
            StringUtils.EMPTY,
            StringUtils.EMPTY,
            party.partyType()),
        roles);
  }

  private String extractRootCauseOrMessage(String rawBody) {
    try {
      BcRegistryExceptionMessageDto dto =
          objectMapper.readValue(rawBody, BcRegistryExceptionMessageDto.class);
      if (StringUtils.isNotBlank(dto.rootCause())) {
        return dto.rootCause();
      }
      if (StringUtils.isNotBlank(dto.errorMessage())) {
        return dto.errorMessage();
      }
    } catch (Exception ignored) {
      // Fall through to raw body handling when payload is not JSON.
    }
    return StringUtils.defaultIfBlank(rawBody, "Unknown BC Registry error");
  }

  private String extractErrorMessage(String rawBody) {
    try {
      BcRegistryExceptionMessageDto dto =
          objectMapper.readValue(rawBody, BcRegistryExceptionMessageDto.class);
      if (StringUtils.isNotBlank(dto.errorMessage())) {
        return dto.errorMessage();
      }
      if (StringUtils.isNotBlank(dto.rootCause())) {
        return dto.rootCause();
      }
    } catch (Exception ignored) {
      // Fall through to raw body handling when payload is not JSON.
    }
    return StringUtils.defaultIfBlank(rawBody, "BC Registry bad request");
  }

  private String buildUnexpectedMessage(int status, String rawBody) {
    String message = extractErrorMessage(rawBody);
    String normalized = StringUtils.normalizeSpace(message);
    String abbreviated = StringUtils.abbreviate(normalized, 500);
    return "BC Registry request failed with status " + status + ": " + abbreviated;
  }
}
