package ca.bc.gov.app.converters;

import static org.junit.jupiter.api.Assertions.assertIterableEquals;

import java.time.Instant;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

@DisplayName("Unit Test | Granted Authorities Converter")
class GrantedAuthoritiesConverterTest {

  private final GrantedAuthoritiesConverter sut = new GrantedAuthoritiesConverter();

  @Test
  @DisplayName("convert should uppercase and prefix roles from client_roles (Keycloak/CSS)")
  void shouldLoadRolesFromClientRoles() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "idir");
    claims.put("client_roles", List.of("CLIENT_ADMIN", "CLIENT_VIEWER"));

    assertAuthorities(
        claims,
        List.of("ROLE_CLIENT_ADMIN", "ROLE_CLIENT_VIEWER", "ROLE_IDIR_USER")
    );
  }

  @Test
  @DisplayName("convert should load roles from resource_access.<azp>.roles fallback")
  void shouldLoadRolesFromResourceAccessAzpFallback() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "idir");
    claims.put("azp", "client-forest-client-management-6732");
    claims.put(
        "resource_access",
        Map.of(
            "client-forest-client-management-6732",
            Map.of("roles", List.of("CLIENT_EDITOR", "CLIENT_SUSPEND"))
        )
    );

    assertAuthorities(
        claims,
        List.of("ROLE_CLIENT_EDITOR", "ROLE_CLIENT_SUSPEND", "ROLE_IDIR_USER")
    );
  }

  @Test
  @DisplayName("convert should use configured client id for resource_access fallback")
  void shouldLoadRolesFromResourceAccessConfiguredClientFallback() {
    GrantedAuthoritiesConverter converter =
        new GrantedAuthoritiesConverter("client-forest-client-management-6732");
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "bceidbusiness");
    claims.put(
        "resource_access",
        Map.of(
            "client-forest-client-management-6732",
            Map.of("roles", List.of("CLIENT_VIEWER"))
        )
    );

    List<String> actualAuthorities = converter.convert(createJwt(claims))
        .stream()
        .map(GrantedAuthority::getAuthority)
        .toList();

    assertIterableEquals(
        List.of("ROLE_CLIENT_VIEWER", "ROLE_BCEIDBUSINESS_USER"),
        actualAuthorities
    );
  }

  @Test
  @DisplayName("convert should filter FAM bookkeeping entries")
  void shouldFilterFamBookkeepingEntries() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "idir");
    claims.put("client_roles", List.of("CLIENT_ADMIN", "FAM:CLIENT_ADMIN:123", "FAM:OTHER"));

    assertAuthorities(claims, List.of("ROLE_CLIENT_ADMIN", "ROLE_IDIR_USER"));
  }

  @Test
  @DisplayName("convert should prefer client_roles over resource_access and cognito groups")
  void shouldPreferClientRoles() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "idir");
    claims.put("client_roles", List.of("CLIENT_ADMIN"));
    claims.put(
        "resource_access",
        Map.of("azp-client", Map.of("roles", List.of("CLIENT_EDITOR")))
    );
    claims.put("cognito:groups", List.of("CLIENT_VIEWER"));

    assertAuthorities(claims, List.of("ROLE_CLIENT_ADMIN", "ROLE_IDIR_USER"));
  }

  @Test
  @DisplayName("convert should keep backward-compatible cognito groups fallback")
  void shouldLoadRolesFromCognitoGroupsFallback() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("custom:idp_name", "idir");
    claims.put("cognito:groups", List.of("client_admin", "data_entry"));

    assertAuthorities(
        claims,
        List.of("ROLE_CLIENT_ADMIN", "ROLE_DATA_ENTRY", "ROLE_IDIR_USER")
    );
  }

  @Test
  @DisplayName("convert should ignore null entries in cognito groups")
  void shouldIgnoreNullEntriesInCognitoGroups() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("custom:idp_name", "idir");
    claims.put("cognito:groups", Arrays.asList("client_admin", null, "data_entry"));

    assertAuthorities(
        claims,
        List.of("ROLE_CLIENT_ADMIN", "ROLE_DATA_ENTRY", "ROLE_IDIR_USER")
    );
  }

  @Test
  @DisplayName("convert should ignore empty or missing cognito groups")
  void shouldIgnoreEmptyOrMissingCognitoGroups() {
    assertAuthorities(
        Map.of(
            "custom:idp_name", "idir",
            "cognito:groups", List.of()
        ),
        List.of("ROLE_IDIR_USER")
    );

    assertAuthorities(
        Map.of(
            "custom:idp_name", "idir",
            "other-claim", "value"
        ),
        List.of("ROLE_IDIR_USER")
    );
  }

  @Test
  @DisplayName("convert should ignore null or non-list cognito groups")
  void shouldIgnoreNullOrNonListCognitoGroups() {
    Map<String, Object> nullGroupsClaims = new HashMap<>();
    nullGroupsClaims.put("custom:idp_name", "idir");
    nullGroupsClaims.put("cognito:groups", null);

    assertAuthorities(nullGroupsClaims, List.of("ROLE_IDIR_USER"));

    assertAuthorities(
        Map.of(
            "custom:idp_name", "idir",
            "cognito:groups", "client_admin"
        ),
        List.of("ROLE_IDIR_USER")
    );
  }

  @Test
  @DisplayName("convert should normalize ca.bc.gov.flnr.fam.* to ROLE_BCSC_USER (BL-005 parity)")
  void shouldNormalizeFamIdpToBcscUserRole() {
    assertAuthorities(
        Map.of("custom:idp_name", "ca.bc.gov.flnr.fam.dev"),
        List.of("ROLE_BCSC_USER")
    );

    assertAuthorities(
        Map.of("identity_provider", "ca.bc.gov.flnr.fam.prod"),
        List.of("ROLE_BCSC_USER")
    );
  }

  @Test
  @DisplayName("convert should normalize bcsc identity_provider to ROLE_BCSC_USER")
  void shouldNormalizeBcscIdentityProvider() {
    assertAuthorities(
        Map.of("identity_provider", "bcsc"),
        List.of("ROLE_BCSC_USER")
    );
  }

  @Test
  @DisplayName("convert should combine FAM-normalized BCSC role with client roles")
  void shouldCombineFamNormalizedBcscRoleWithClientRoles() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "ca.bc.gov.flnr.fam.test");
    claims.put("client_roles", List.of("client_admin"));

    assertAuthorities(
        claims,
        List.of("ROLE_CLIENT_ADMIN", "ROLE_BCSC_USER")
    );
  }

  @Test
  @DisplayName("convert should map bceidbusiness idp to ROLE_BCEIDBUSINESS_USER (BL-005 parity)")
  void shouldMapBceidBusinessIdpToRole() {
    assertAuthorities(
        Map.of("custom:idp_name", "bceidbusiness"),
        List.of("ROLE_BCEIDBUSINESS_USER")
    );

    assertAuthorities(
        Map.of("identity_provider", "bceidbusiness"),
        List.of("ROLE_BCEIDBUSINESS_USER")
    );
  }

  @Test
  @DisplayName("convert should fall back to ROLE_NONE_USER when idp claim is missing")
  void shouldFallbackToNoneUserWhenIdpNameMissing() {
    assertAuthorities(
        Map.of("other-claim", "value"),
        List.of("ROLE_NONE_USER")
    );
  }

  @Test
  @DisplayName("convert should handle malformed role/resource claims defensively")
  void shouldHandleMalformedClaimsDefensively() {
    Map<String, Object> claims = new HashMap<>();
    claims.put("identity_provider", "idir");
    claims.put("client_roles", "not-a-list");
    claims.put("resource_access", "not-a-map");
    claims.put("cognito:groups", Map.of("unexpected", "shape"));

    assertAuthorities(claims, List.of("ROLE_IDIR_USER"));
  }

  @Test
  @DisplayName("convert should map unknown provider to uppercase ROLE_{IDP}_USER")
  void shouldMapUnknownProviderDefensively() {
    assertAuthorities(
        Map.of("identity_provider", "newidp"),
        List.of("ROLE_NEWIDP_USER")
    );
  }

  @Test
  @DisplayName("convert should return no app roles when claims are missing or malformed")
  void shouldReturnNoAppRolesWhenMissing() {
    assertAuthorities(
        Map.of("identity_provider", "idir"),
        List.of("ROLE_IDIR_USER")
    );
  }

  private void assertAuthorities(Map<String, Object> claims, List<String> expectedAuthorities) {
    List<String> actualAuthorities = sut.convert(createJwt(claims))
        .stream()
        .map(GrantedAuthority::getAuthority)
        .toList();

    assertIterableEquals(expectedAuthorities, actualAuthorities);
  }

  private Jwt createJwt(Map<String, Object> claims) {
    return new Jwt(
        "token-value",
        Instant.now(),
        Instant.now().plusSeconds(3600),
        Map.of("alg", "HS256", "typ", "JWT"),
        claims
    );
  }
}
