package ca.bc.gov.app.service.bcregistry;

import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOCOBJ_ANY;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOCOBJ_GP;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOCOBJ_SP_ORG;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOCOBJ_SP_PERSON;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOCOBJ_XP;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOC_GP;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOC_REQ_FAIL;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOC_REQ_RES;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOC_SP_ORG;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_DOC_SP_PERSON;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_401;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_500;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_ANY;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_EMPTY;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_FAIL;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_GP;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_SP_ORG;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_SP_PERSON;
import static ca.bc.gov.app.BcRegistryTestConstants.BCREG_FACET_XP;
import static ca.bc.gov.app.BcRegistryTestConstants.NO_DATA;
import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalToJson;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.status;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.junit.jupiter.api.Named.named;

import ca.bc.gov.app.dto.bcregistry.BcRegistryDocumentDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetPartyDto;
import ca.bc.gov.app.dto.bcregistry.BcRegistryFacetSearchResultEntryDto;
import ca.bc.gov.app.exception.UnexpectedErrorException;
import ca.bc.gov.app.extensions.AbstractTestContainerIntegrationTest;
import ca.bc.gov.app.extensions.WiremockLogNotifier;
import com.github.tomakehurst.wiremock.http.Fault;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import java.time.Duration;
import java.util.List;
import java.util.stream.Stream;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.web.server.ResponseStatusException;
import reactor.test.StepVerifier;
import reactor.test.StepVerifier.FirstStep;

@Slf4j
@DisplayName("Integrated Test | BC Registry Service")
class BcRegistryServiceIntegrationTest extends AbstractTestContainerIntegrationTest {

  private static final String IDENTIFIER = "C0123456";
  private static final String SP_IDENTIFIER = "FM0123210";
  private static final String DOCUMENT_KEY = "aa0a00a0a";

  @Autowired
  private BcRegistryService service;

  @RegisterExtension
  static WireMockExtension bcRegistryStub = WireMockExtension
      .newInstance()
      .options(
          wireMockConfig()
              .port(10040)
              .notifier(new WiremockLogNotifier())
              .asynchronousResponseEnabled(true)
              .stubRequestLoggingDisabled(false)
      )
      .configureStaticDsl(true)
      .build();


  @BeforeEach
  public void setUp() {
    bcRegistryStub.resetAll();
  }

  @ParameterizedTest(name = "Search by facets: {0}")
  @MethodSource("byFacets")
  @DisplayName("should search and get facets")
  void shouldSearch(
      String data,
      String response,
      int responseStatus,
      BcRegistryFacetSearchResultEntryDto expected
  ) {

    bcRegistryStub
        .stubFor(
            post(urlPathEqualTo("/registry-search/api/v2/search/businesses"))
                .withRequestBody(equalToJson(
                        String.format("""
                            {
                              "query": { "value": "%s","name": "%s" },
                              "categories":{ "status":["ACTIVE"] },
                              "rows": 100,
                              "start":0
                            }""", data, data)
                    )
                )
                .willReturn(
                    aResponse()
                        .withStatus(responseStatus)
                        .withHeader("Content-Type", "application/json")
                        .withBody(response)
                )
        );

    FirstStep<BcRegistryFacetSearchResultEntryDto> step =
        service
            .searchByFacets(data,null)
            .as(StepVerifier::create);

    if (responseStatus != 200) {
      step.expectError(ResponseStatusException.class).verify();
    } else {
      if (expected == null) {
        step.expectNextCount(0).verifyComplete();
      } else {
        step.expectNext(expected).verifyComplete();
      }
    }
  }

  @ParameterizedTest(name = "Get document: {0}")
  @MethodSource("byDocument")
  @DisplayName("should request document")
  void shouldRequestData(
      String data,
      String documentRequestResponse,
      int documentRequestStatus,
      String documentResponseResponse,
      int documentResponseStatus,
      String facetResponse,
      boolean shouldFail,
      BcRegistryDocumentDto expected
  ) {

    bcRegistryStub
        .stubFor(
            post(urlPathEqualTo("/registry-search/api/v2/search/businesses"))
                .willReturn(
                    aResponse()
                        .withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody(facetResponse)
                )
        );

    bcRegistryStub
        .stubFor(post(urlPathEqualTo(
            "/registry-search/api/v1/businesses/" + data + "/documents/requests"))
            .willReturn(
                status(documentRequestStatus)
                    .withHeader("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                    .withBody(documentRequestResponse)
            )
        );

    bcRegistryStub
        .stubFor(get(urlPathEqualTo(
            "/registry-search/api/v1/businesses/" + data + "/documents/aa0a00a0a"))
            .willReturn(
                status(documentResponseStatus)
                    .withHeader("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                    .withBody(documentResponseResponse)
            )
        );

    FirstStep<BcRegistryDocumentDto> step =
        service
            .requestDocumentData(data)
            .as(StepVerifier::create);

    if (shouldFail) {
      step.expectError(ResponseStatusException.class).verify();
    } else {
      step.expectNext(expected).verifyComplete();
    }
  }

  @Test
  @DisplayName("should error when facet response is malformed JSON")
  void shouldErrorWhenFacetResponseIsMalformedJson() {

    bcRegistryStub
        .stubFor(
            post(urlPathEqualTo("/registry-search/api/v2/search/businesses"))
                .willReturn(
                    aResponse()
                        .withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("this is not valid json at all {{{")
                )
        );

    service
        .searchByFacets("C0123456", null)
        .as(StepVerifier::create)
        .expectError(UnexpectedErrorException.class)
        .verify();
  }

  @Test
  @DisplayName("should answer from the facet branch while the document branch also runs")
  void shouldGetGoodStandingFromFacet() {
    // The facet answer is delayed just enough to guarantee the document request that the race
    // fires concurrently is logged by WireMock before the race is won, keeping counts stable.
    stubFacet(200, BCREG_FACET_ANY, 200);
    // The document branch always fires now; here it fails and is isolated to an empty completion.
    stubDocumentRequest(IDENTIFIER, 500, BCREG_FACET_FAIL);

    service.getGoodStanding(IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("Y")
        .verifyComplete();

    bcRegistryStub.verify(1, postRequestedFor(urlPathEqualTo(facetPath())));
    bcRegistryStub.verify(1, postRequestedFor(urlPathEqualTo(docRequestPath(IDENTIFIER))));
    bcRegistryStub.verify(0, getRequestedFor(urlPathEqualTo(docGetPath(IDENTIFIER))));
  }

  @Test
  @DisplayName("should map a false facet good standing to N")
  void shouldGetNotInGoodStandingFromFacet() {
    stubFacet(200, asNotInGoodStanding(BCREG_FACET_ANY), 200);
    stubDocumentRequest(IDENTIFIER, 500, BCREG_FACET_FAIL);

    service.getGoodStanding(IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("N")
        .verifyComplete();
  }

  @Test
  @DisplayName("should return the facet value fast even when the document round trip is slow")
  void shouldWinRaceWithFacetAgainstSlowDocumentEndpoints() {
    stubFacet(200, BCREG_FACET_ANY, 0);
    // ~1.0s doc-request + ~0.9s doc-get in production, inflated here so any sequential wait for the
    // document branch would blow the 3s bound: passing within it proves the race, not a fallback.
    stubDocumentRequest(IDENTIFIER, 201, BCREG_DOC_REQ_RES, 5_000);
    stubDocumentGet(IDENTIFIER, 200, BCREG_DOC_SP_PERSON, 5_000);

    service.getGoodStanding(IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("Y")
        .expectComplete()
        .verify(Duration.ofSeconds(3));
  }

  @Test
  @DisplayName("should answer from the document branch when the facet omits good standing")
  void shouldAnswerFromDocumentWhenFacetOmitsGoodStanding() {
    // What BC Registry does for SP/GP/LL/LP/S/C/XP: a hit with no goodStanding field at all.
    stubFacet(200, BCREG_FACET_SP_PERSON, 0);
    stubDocumentRequest(SP_IDENTIFIER, 201, BCREG_DOC_REQ_RES);
    stubDocumentGet(SP_IDENTIFIER, 200, BCREG_DOC_SP_PERSON);

    service.getGoodStanding(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("Y")
        .verifyComplete();
  }

  @Test
  @DisplayName("should answer N from the document when the facet omits good standing")
  void shouldAnswerNotInGoodStandingFromDocumentWhenFacetOmitsGoodStanding() {
    stubFacet(200, BCREG_FACET_SP_PERSON, 0);
    stubDocumentRequest(SP_IDENTIFIER, 201, BCREG_DOC_REQ_RES);
    stubDocumentGet(SP_IDENTIFIER, 200, asNotInGoodStanding(BCREG_DOC_SP_PERSON));

    service.getGoodStanding(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("N")
        .verifyComplete();
  }

  @Test
  @DisplayName("should answer from the document branch when the facet returns no results")
  void shouldAnswerFromDocumentWhenFacetHasNoResults() {
    // Regression guard for the pre-race sequential design: searchByFacets hard-filters
    // status=ACTIVE, so a HIST/ENDED/HDFS business yields an empty facet flux and .next() never
    // reaches the document fallback. Racing the two sources restores the document answer for that
    // whole client class.
    stubFacet(200, BCREG_FACET_EMPTY, 0);
    stubDocumentRequest(SP_IDENTIFIER, 201, BCREG_DOC_REQ_RES);
    stubDocumentGet(SP_IDENTIFIER, 200, BCREG_DOC_SP_PERSON);

    service.getGoodStanding(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("Y")
        .verifyComplete();
  }

  @Test
  @DisplayName("should return unknown when both sources fail, never an error")
  void shouldReturnUnknownWhenBothSourcesFail() {
    stubFacet(500, BCREG_FACET_500, 0);
    stubDocumentRequest(IDENTIFIER, 500, BCREG_FACET_500);

    service.getGoodStanding(IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext(StringUtils.EMPTY)
        .verifyComplete();

    // A 500 is a delivered request: it must not be replayed. One search, one document request.
    bcRegistryStub.verify(1, postRequestedFor(urlPathEqualTo(facetPath())));
    bcRegistryStub.verify(1, postRequestedFor(urlPathEqualTo(docRequestPath(IDENTIFIER))));
  }

  @Test
  @DisplayName("should return unknown when neither source reports good standing")
  void shouldReturnUnknownWhenNeitherSourceReportsGoodStanding() {
    stubFacet(200, BCREG_FACET_EMPTY, 0);
    stubDocumentRequest(SP_IDENTIFIER, 201, BCREG_DOC_REQ_RES);
    // A document payload with no business block must not NPE the document branch.
    stubDocumentGet(SP_IDENTIFIER, 200, NO_DATA);

    service.getGoodStanding(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext(StringUtils.EMPTY)
        .expectComplete()
        .verify();
  }

  @Test
  @DisplayName("should complete without a document when the request omits the documents array")
  void shouldNotFailWhenDocumentRequestHasNoDocuments() {
    // Regression for the bare NPE: flatMapIterable throws on a null list, and that error is not a
    // NoClientDataFound, so it escaped the fallback below and became a 500 on this path.
    bcRegistryStub.stubFor(
        post(urlPathEqualTo(docRequestPath(SP_IDENTIFIER)))
            .willReturn(aResponse()
                .withStatus(200)
                .withHeader("Content-Type", "application/json")
                .withBody("{\"businessIdentifier\": \"FM0123210\"}"))
    );

    service.requestDocumentData(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNextCount(0)
        .verifyComplete();
  }

  @Test
  @DisplayName("should degrade to unknown when the document request omits the documents array")
  void shouldReturnUnknownWhenDocumentRequestHasNoDocumentsArray() {
    // Same payload seen from the race: it must yield the contract's "" and never an error.
    stubFacet(200, BCREG_FACET_EMPTY, 0);
    stubDocumentRequest(SP_IDENTIFIER, 200, "{\"businessIdentifier\": \"FM0123210\"}");

    service.getGoodStanding(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext(StringUtils.EMPTY)
        .expectComplete()
        .verify();
  }

  @Test
  @DisplayName("should degrade to unknown when the registry drops the connection")
  void shouldReturnUnknownWhenRegistryResetsConnection() {
    stubFacetFault();
    stubDocumentRequestFault(IDENTIFIER);

    service.getGoodStanding(IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext(StringUtils.EMPTY)
        .expectComplete()
        .verify(Duration.ofSeconds(20));
  }

  @Test
  @DisplayName("should answer from the document when the facet lookup stalls past its budget")
  void shouldAnswerFromDocumentWhenFacetLookupStalls() {
    // Replaces the pre-race expectation that a facet stall surfaced as an error: the facet leg's
    // five second read timeout is now isolated to an empty completion, so the endpoint keeps
    // answering from the document leg instead of returning a 5xx to the summary panel.
    stubFacet(200, BCREG_FACET_SP_PERSON, 15_000);
    stubDocumentRequest(SP_IDENTIFIER, 201, BCREG_DOC_REQ_RES);
    stubDocumentGet(SP_IDENTIFIER, 200, BCREG_DOC_SP_PERSON);

    service.getGoodStanding(SP_IDENTIFIER)
        .as(StepVerifier::create)
        .expectNext("Y")
        .expectComplete()
        .verify(Duration.ofSeconds(10));
  }

  private String asNotInGoodStanding(String json) {
    return json.replace("\"goodStanding\": true", "\"goodStanding\": false");
  }

  private static String facetPath() {
    return "/registry-search/api/v2/search/businesses";
  }

  private static String docRequestPath(String identifier) {
    return "/registry-search/api/v1/businesses/" + identifier + "/documents/requests";
  }

  private static String docGetPath(String identifier) {
    return "/registry-search/api/v1/businesses/" + identifier + "/documents/" + DOCUMENT_KEY;
  }

  private void stubFacet(int status, String body, int delayMs) {
    bcRegistryStub.stubFor(
        post(urlPathEqualTo(facetPath()))
            .willReturn(
                aResponse()
                    .withStatus(status)
                    .withFixedDelay(delayMs)
                    .withHeader("Content-Type", "application/json")
                    .withBody(body)
            )
    );
  }

  private void stubFacetFault() {
    bcRegistryStub.stubFor(
        post(urlPathEqualTo(facetPath()))
            .willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER))
    );
  }

  private void stubDocumentRequest(String identifier, int status, String body) {
    stubDocumentRequest(identifier, status, body, 0);
  }

  private void stubDocumentRequest(String identifier, int status, String body, int delayMs) {
    bcRegistryStub.stubFor(
        post(urlPathEqualTo(docRequestPath(identifier)))
            .willReturn(
                aResponse()
                    .withStatus(status)
                    .withFixedDelay(delayMs)
                    .withHeader("Content-Type", "application/json")
                    .withBody(body)
            )
    );
  }

  private void stubDocumentRequestFault(String identifier) {
    bcRegistryStub.stubFor(
        post(urlPathEqualTo(docRequestPath(identifier)))
            .willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER))
    );
  }

  private void stubDocumentGet(String identifier, int status, String body) {
    stubDocumentGet(identifier, status, body, 0);
  }

  private void stubDocumentGet(String identifier, int status, String body, int delayMs) {
    bcRegistryStub.stubFor(
        get(urlPathEqualTo(docGetPath(identifier)))
            .willReturn(
                aResponse()
                    .withStatus(status)
                    .withFixedDelay(delayMs)
                    .withHeader("Content-Type", "application/json")
                    .withBody(body)
            )
    );
  }

  private static Stream<Arguments> byFacets() {
    return Stream.of(
        Arguments.of(
            named("Request messed up", "C0123456"),
            BCREG_FACET_FAIL, 400, null
        ),
        Arguments.of(
            named("Wrong key", "C0123456"),
            BCREG_FACET_401, 401, null
        ),
        Arguments.of(
            named("500 error", "C0123456"),
            BCREG_FACET_500, 500, null
        ),
        Arguments.of(
            named("No data", "C0123456"),
            BCREG_FACET_EMPTY, 200, null
        ),
        Arguments.of(
            named("Corporation", "C0123456"),
            BCREG_FACET_ANY, 200,
            new BcRegistryFacetSearchResultEntryDto(
                "100000000000001",
                "C0123456",
                "C",
                "EXAMPLE COMPANY LTD.",
                "ACTIVE",
                true,
                null
            )
        ),
        Arguments.of(
            named("Sole Prop owned by corporation", "FM0123456"),
            BCREG_FACET_SP_ORG, 200,
            new BcRegistryFacetSearchResultEntryDto(
                "100000000000002",
                "FM0123456",
                "SP",
                "EXAMPLE SOLE PROPRIETORSHIP",
                "ACTIVE",
                null,
                List.of(
                    new BcRegistryFacetPartyDto(
                        "EXAMPLE COMPANY LTD.",
                        List.of("proprietor"),
                        "organization"
                    )
                )
            )
        ),
        Arguments.of(
            named("Sole Prop owned by person", "FM0123210"),
            BCREG_FACET_SP_PERSON, 200,
            new BcRegistryFacetSearchResultEntryDto(
                "100000000000003",
                "FM0123210",
                "SP",
                "EXAMPLE SOLE PROPRIETORSHIP",
                "ACTIVE",
                null,
                List.of(
                    new BcRegistryFacetPartyDto(
                        "JOHNATHAN WICK",
                        List.of("proprietor"),
                        "person"
                    )
                )
            )
        ),
        Arguments.of(
            named("General partnership with multiple partners", "FM0123432"),
            BCREG_FACET_GP, 200,
            new BcRegistryFacetSearchResultEntryDto(
                StringUtils.EMPTY,
                "FM0123432",
                "GP",
                "GENERAL PARTNERSHIP",
                "ACTIVE",
                null,
                List.of(
                    new BcRegistryFacetPartyDto(
                        "JOHNATHAN VALELONG WICK",
                        List.of("partner"),
                        "person"
                    ),
                    new BcRegistryFacetPartyDto(
                        "RUSKA ROMA",
                        List.of("partner"),
                        "person"
                    )
                )
            )
        ),
        Arguments.of(
            named("XP means some kind of partnership", "XP0123456"),
            BCREG_FACET_XP, 200,
            new BcRegistryFacetSearchResultEntryDto(
                null,
                "XP0123456",
                "XP",
                "EXAMPLE FUND",
                "ACTIVE",
                null,
                List.of(
                    new BcRegistryFacetPartyDto(
                        "EXAMPLE INVESTMENTS INC.",
                        List.of("partner"),
                        "organization"
                    )
                )
            )
        )
    );
  }

  private static Stream<Arguments> byDocument() {
    return
        Stream.of(
            Arguments.of(
                named("Request messed up", "C0123456"),
                BCREG_FACET_FAIL, 400,
                BCREG_FACET_FAIL, 400,
                NO_DATA, true,
                null
            ),
            Arguments.of(
                named("Wrong key", "C0123456"),
                BCREG_FACET_401, 401,
                BCREG_FACET_401, 401,
                NO_DATA, true,
                null
            ),
            Arguments.of(
                named("500 error", "C0123456"),
                BCREG_FACET_500, 500,
                BCREG_FACET_500, 500,
                NO_DATA, true,
                null
            ),
            Arguments.of(
                named("Company do not have response", "C0123456"),
                BCREG_DOC_REQ_FAIL, 400,
                NO_DATA, 200,
                BCREG_FACET_ANY, false,
                BCREG_DOCOBJ_ANY
            ),
            Arguments.of(
                named("Sole proprietorship owned by person", "FM0123210"),
                BCREG_DOC_REQ_RES, 201,
                BCREG_DOC_SP_PERSON, 200,
                BCREG_FACET_EMPTY, false,
                BCREG_DOCOBJ_SP_PERSON
            ),
            Arguments.of(
                named("Sole proprietorship owned by organization", "FM0123456"),
                BCREG_DOC_REQ_RES, 201,
                BCREG_DOC_SP_ORG, 200,
                BCREG_FACET_EMPTY, false,
                BCREG_DOCOBJ_SP_ORG
            ),
            Arguments.of(
                named("General partnership with multiple owners", "FM0123432"),
                BCREG_DOC_REQ_RES, 201,
                BCREG_DOC_GP, 200,
                BCREG_FACET_EMPTY, false,
                BCREG_DOCOBJ_GP
            ),
            Arguments.of(
                named("XP with a single org owner", "XP0123456"),
                BCREG_DOC_REQ_FAIL, 400,
                NO_DATA, 200,
                BCREG_FACET_XP, false,
                BCREG_DOCOBJ_XP
            ),
            Arguments.of(
                named("Malformed document JSON falls back to facet", "C0123456"),
                BCREG_DOC_REQ_RES, 201,
                "this is not valid json {{{", 200,
                BCREG_FACET_ANY, false,
                BCREG_DOCOBJ_ANY
            )
        );

  }

}