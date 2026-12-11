package ca.bc.gov.app.utils;

import static org.junit.jupiter.api.Assertions.assertEquals;

import ca.bc.gov.app.util.JwtPrincipalUtil;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;
import org.jetbrains.annotations.NotNull;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

@DisplayName("Unit Test | JwtPrincipalUtil")
class JwtPrincipalUtilTest {

  @ParameterizedTest(name = "For provider claim {0} provider is {1}")
  @CsvSource({
    "ca.bc.gov.flnr.fam.dev, BCSC",
    "idir, IDIR",
    "azureidir, IDIR",
    "bceidbusiness, BCEIDBUSINESS",
    "bcsc, BCSC",
    "'', ''"
  })
  @DisplayName("get provider (legacy custom:idp_name and Keycloak identity_provider)")
  void shouldGetProvider(String idpName, String provider) {
    Map<String, Object> legacyClaims = Map.of("custom:idp_name", idpName);
    Map<String, Object> keycloakClaims = Map.of("identity_provider", idpName);

    assertEquals(
        provider,
        JwtPrincipalUtil.getProvider(createJwtAuthenticationTokenWithAttributes(legacyClaims)));
    assertEquals(provider, JwtPrincipalUtil.getProvider(createJwt(legacyClaims)));
    assertEquals(
        provider,
        JwtPrincipalUtil.getProvider(createJwtAuthenticationTokenWithAttributes(keycloakClaims)));
    assertEquals(provider, JwtPrincipalUtil.getProvider(createJwt(keycloakClaims)));
  }

  @ParameterizedTest(name = "For custom:idp_username {0} and custom:idp_name {1} userId is {2}")
  @CsvSource({
    "username, userid, ca.bc.gov.flnr.fam.dev, BCSC\\username",
    "username, userid, idir, IDIR\\username",
    "username, userid, bceidbusiness, BCEIDBUSINESS\\username",
    "'', userid, ca.bc.gov.flnr.fam.dev, BCSC\\userid",
    "'', userid, idir, IDIR\\userid",
    "'', userid, bceidbusiness, BCEIDBUSINESS\\userid",
    "'', '','', ''"
  })
  @DisplayName("get userId returns userId prefixed with provider when userId is not blank")
  void shouldGetUserId(String idpUsername, String idpUserId, String idpName, String expected) {
    Map<String, Object> claims =
        Map.of(
            "custom:idp_username", idpUsername,
            "custom:idp_user_id", idpUserId,
            "custom:idp_name", idpName);

    assertEquals(
        expected, JwtPrincipalUtil.getUserId(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(expected, JwtPrincipalUtil.getUserId(createJwt(claims)));
  }

  @Test
  @DisplayName("get userId supports Keycloak/CSS claim shapes")
  void shouldGetUserIdFromKeycloakClaims() {
    Map<String, Object> idirClaims =
        Map.of(
            "identity_provider", "idir",
            "idir_username", "jdoe",
            "idir_user_guid", "GUID123");
    assertEquals(
        "IDIR\\jdoe",
        JwtPrincipalUtil.getUserId(createJwtAuthenticationTokenWithAttributes(idirClaims)));
    assertEquals("IDIR\\jdoe", JwtPrincipalUtil.getUserId(createJwt(idirClaims)));

    Map<String, Object> bceidClaims =
        Map.of(
            "identity_provider", "bceidbusiness",
            "bceid_username", "BCEIDUSER",
            "bceid_user_guid", "GUID456");
    assertEquals(
        "BCEIDBUSINESS\\BCEIDUSER",
        JwtPrincipalUtil.getUserId(createJwtAuthenticationTokenWithAttributes(bceidClaims)));
    assertEquals("BCEIDBUSINESS\\BCEIDUSER", JwtPrincipalUtil.getUserId(createJwt(bceidClaims)));

    Map<String, Object> guidFallback =
        Map.of(
            "identity_provider", "idir",
            "idir_user_guid", "GUID123");
    assertEquals("IDIR\\GUID123", JwtPrincipalUtil.getUserId(createJwt(guidFallback)));
  }

  @ParameterizedTest(name = "For custom:idp_business_id {0} id is {1}")
  @ValueSource(strings = {"businessId", ""})
  @DisplayName("get businessId")
  void shouldGetBusinessId(String value) {
    Map<String, Object> claims = Map.of("custom:idp_business_id", value);

    assertEquals(
        value, JwtPrincipalUtil.getBusinessId(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(value, JwtPrincipalUtil.getBusinessId(createJwt(claims)));
  }

  @ParameterizedTest(name = "For custom:idp_business_name {0} name is {1}")
  @ValueSource(strings = {"The Business Name", ""})
  @DisplayName("get businessName")
  void shouldGetBusinessName(String value) {
    Map<String, Object> claims = Map.of("custom:idp_business_name", value);

    assertEquals(
        value,
        JwtPrincipalUtil.getBusinessName(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(value, JwtPrincipalUtil.getBusinessName(createJwt(claims)));
  }

  @Test
  @DisplayName("get businessId/businessName support Keycloak/CSS BCeID claim shapes")
  void shouldGetBusinessFieldsFromKeycloakClaims() {
    Map<String, Object> claims =
        Map.of(
            "identity_provider", "bceidbusiness",
            "bceid_business_guid", "guid-123",
            "bceid_business_name", "Example Inc.");

    assertEquals("guid-123", JwtPrincipalUtil.getBusinessId(createJwt(claims)));
    assertEquals("Example Inc.", JwtPrincipalUtil.getBusinessName(createJwt(claims)));
  }

  @ParameterizedTest(name = "BL-005 businessId parity for {0}")
  @CsvSource({
    "idir, ''",
    "bceidbusiness, 'business-123'",
    "ca.bc.gov.flnr.fam.dev, ''",
    "ca.bc.gov.flnr.fam.test, 'bcsc-business-456'"
  })
  @DisplayName("getBusinessId extracts business id across IDPs (BL-005 parity)")
  void shouldExtractBusinessIdAcrossIdps(String idpName, String expectedBusinessId) {
    // BL-005 parity: businessId extraction is claim-driven and must remain stable across IDPs.
    // NOTE: TestConstants.getClaims("bcsc") has a known anomaly (custom:idp_name "idir");
    // do not use it as a BCSC/FAM parity fixture.
    Map<String, Object> claims = new HashMap<>();
    claims.put("custom:idp_name", idpName);
    claims.put("custom:idp_business_id", expectedBusinessId);

    assertEquals(
        expectedBusinessId,
        JwtPrincipalUtil.getBusinessId(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(expectedBusinessId, JwtPrincipalUtil.getBusinessId(createJwt(claims)));
  }

  @ParameterizedTest(name = "BL-005 businessName parity for {0}")
  @CsvSource({
    "idir, ''",
    "bceidbusiness, 'Example Inc.'",
    "ca.bc.gov.flnr.fam.dev, ''",
    "ca.bc.gov.flnr.fam.test, 'BCSC Business'"
  })
  @DisplayName("getBusinessName extracts business name across IDPs (BL-005 parity)")
  void shouldExtractBusinessNameAcrossIdps(String idpName, String expectedBusinessName) {
    Map<String, Object> claims = new HashMap<>();
    claims.put("custom:idp_name", idpName);
    claims.put("custom:idp_business_name", expectedBusinessName);

    assertEquals(
        expectedBusinessName,
        JwtPrincipalUtil.getBusinessName(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(expectedBusinessName, JwtPrincipalUtil.getBusinessName(createJwt(claims)));
  }

  @Test
  @DisplayName("getBusinessId/getBusinessName return empty when claims absent across IDPs")
  void shouldReturnEmptyBusinessFieldsWhenClaimsAbsent() {
    for (String idpName : List.of("idir", "bceidbusiness", "ca.bc.gov.flnr.fam.dev")) {
      Map<String, Object> claims = Map.of("identity_provider", idpName);

      assertEquals(
          "", JwtPrincipalUtil.getBusinessId(createJwtAuthenticationTokenWithAttributes(claims)));
      assertEquals("", JwtPrincipalUtil.getBusinessId(createJwt(claims)));
      assertEquals(
          "", JwtPrincipalUtil.getBusinessName(createJwtAuthenticationTokenWithAttributes(claims)));
      assertEquals("", JwtPrincipalUtil.getBusinessName(createJwt(claims)));
    }
  }

  @ParameterizedTest(name = "For email {0} email is {1}")
  @ValueSource(strings = {"my_email_is@mail.ca", ""})
  @DisplayName("get email")
  void shouldGetEmail(String value) {
    Map<String, Object> claims = Map.of("email", value);

    assertEquals(
        value, JwtPrincipalUtil.getEmail(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(value, JwtPrincipalUtil.getEmail(createJwt(claims)));
  }

  @ParameterizedTest(
      name = "For given_name {0} family_name {1} display {2} idp {3} fullname is {4}")
  @CsvSource({
    "John, Wick, '',  ca.bc.gov.flnr.fam.dev, John Wick",
    "John, Wick, '',  idir, John Wick",
    "'', '', 'John Wick',  bceidbusiness, John Wick",
    "'', '', 'John Valeus Wick',  bceidbusiness, John Valeus Wick",
    "'', '', 'Wick, John WLRS:EX',  idir, John Wick",
    "'', '', 'da Silva, Anderson WLRS:EX',  idir, Anderson da Silva",
    "'', '', 'Wick, John V WLRS:EX',  idir, John V Wick",
    "'', '', '',  bceidbusiness, ''",
    "'', '', '', '', ''"
  })
  @DisplayName("get name supports legacy and Keycloak display claim")
  void shouldGetName(
      String givenName, String familyName, String displayName, String idpName, String expected) {
    Map<String, Object> legacyClaims =
        Map.of(
            "given_name", givenName,
            "family_name", familyName,
            "custom:idp_name", idpName,
            "custom:idp_display_name", displayName);
    Map<String, Object> keycloakClaims =
        Map.of(
            "given_name", givenName,
            "family_name", familyName,
            "identity_provider", idpName,
            "display_name", displayName);

    assertEquals(
        expected,
        JwtPrincipalUtil.getName(createJwtAuthenticationTokenWithAttributes(legacyClaims)));
    assertEquals(expected, JwtPrincipalUtil.getName(createJwt(legacyClaims)));
    assertEquals(
        expected,
        JwtPrincipalUtil.getName(createJwtAuthenticationTokenWithAttributes(keycloakClaims)));
    assertEquals(expected, JwtPrincipalUtil.getName(createJwt(keycloakClaims)));
  }

  @ParameterizedTest(
      name = "For given_name {0} family_name {1} display {2} idp {3} last name is {4}")
  @CsvSource({
    "John, Wick, '',  ca.bc.gov.flnr.fam.dev, Wick",
    "John, Wick, '',  idir, Wick",
    "'', '', 'John Wick',  bceidbusiness, Wick",
    "'', '', 'John Valeus Wick',  bceidbusiness, Valeus Wick",
    "'', '', 'Wick, John WLRS:EX',  idir, Wick",
    "'', '', 'da Silva, Anderson WLRS:EX',  idir, da Silva",
    "'', '', 'Wick, John V WLRS:EX',  idir, V Wick",
    "'', '', '',  bceidbusiness, ''",
    "'', '', '', '', ''"
  })
  @DisplayName("get last name supports legacy and Keycloak display claim")
  void shouldGetLastName(
      String givenName, String familyName, String displayName, String idpName, String expected) {
    Map<String, Object> claims = new HashMap<>();
    claims.put("given_name", givenName);
    claims.put("family_name", familyName);
    claims.put("custom:idp_name", idpName);
    claims.put("custom:idp_display_name", displayName);

    assertEquals(
        expected, JwtPrincipalUtil.getLastName(createJwtAuthenticationTokenWithAttributes(claims)));
    assertEquals(expected, JwtPrincipalUtil.getLastName(createJwt(claims)));
  }

  @Test
  @DisplayName("should return empty for unknown/malformed provider and missing claims")
  void shouldHandleMalformedClaimsDefensively() {
    assertEquals("", JwtPrincipalUtil.getProvider(createJwt(Map.of("sub", "test"))));
    assertEquals("", JwtPrincipalUtil.getUserId(createJwt(Map.of("identity_provider", "idir"))));
    assertEquals("", JwtPrincipalUtil.getBusinessId(createJwt(Map.of("unexpected", "value"))));
    assertEquals(
        "", JwtPrincipalUtil.getBusinessName(createJwt(Map.of("bceid_business_name", ""))));
  }

  private JwtAuthenticationToken createJwtAuthenticationTokenWithAttributes(
      Map<String, Object> attributes) {
    return new JwtAuthenticationToken(createJwt(attributes), List.of());
  }

  private static @NotNull Jwt createJwt(Map<String, Object> attributes) {
    return new Jwt(
        "token",
        LocalDateTime.now().minusMinutes(10).toInstant(ZoneOffset.UTC),
        LocalDateTime.now().plusMinutes(90).toInstant(ZoneOffset.UTC),
        Map.of("alg", "HS256", "typ", "JWT"),
        attributes);
  }

  @ParameterizedTest
  @DisplayName("getGroups should return expected group list")
  @MethodSource("provideGroupsTestData")
  void shouldGetGroups(Map<String, Object> tokenAttributes, Set<String> expectedGroups) {
    JwtAuthenticationToken jwtAuthenticationToken =
        tokenAttributes == null
            ? null
            : createJwtAuthenticationTokenWithAttributes(tokenAttributes);

    Set<String> actualGroups = JwtPrincipalUtil.getGroups(jwtAuthenticationToken);

    assertEquals(expectedGroups, actualGroups);
  }

  private static Stream<Arguments> provideGroupsTestData() {
    return Stream.of(
        Arguments.of(Map.of("cognito:groups", List.of("CLIENT_ADMIN")), Set.of("CLIENT_ADMIN")),
        Arguments.of(Map.of("cognito:groups", List.of()), Set.of()),
        Arguments.of(
            new HashMap<>() {
              {
                put("cognito:groups", null);
              }
            },
            Set.of()),
        Arguments.of(
            Map.of("client_roles", List.of("CLIENT_EDITOR", "FAM:BOOKKEEPING")),
            Set.of("CLIENT_EDITOR")),
        Arguments.of(
            Map.of(
                "azp",
                "client-forest-client-management-6732",
                "resource_access",
                Map.of(
                    "client-forest-client-management-6732",
                    Map.of("roles", List.of("CLIENT_VIEWER")))),
            Set.of("CLIENT_VIEWER")),
        Arguments.of(Map.of("otherKey", "someValue"), Set.of()),
        Arguments.of(null, Set.of()));
  }

  @ParameterizedTest
  @DisplayName("getGroups(Jwt) should return expected group list (BL-005 parity)")
  @MethodSource("provideGroupsTestData")
  void shouldGetGroupsFromJwt(Map<String, Object> tokenAttributes, Set<String> expectedGroups) {
    Jwt jwt = tokenAttributes == null ? null : createJwt(tokenAttributes);

    Set<String> actualGroups = JwtPrincipalUtil.getGroups(jwt);

    assertEquals(expectedGroups, actualGroups);
  }
}
