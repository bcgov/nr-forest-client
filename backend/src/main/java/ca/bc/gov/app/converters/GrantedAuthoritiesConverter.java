package ca.bc.gov.app.converters;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.stream.Stream;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Converts a {@link Jwt} into Spring Security authorities.
 *
 * <p>Role authorities are loaded from Keycloak/CSS claims first ({@code client_roles}, then
 * {@code resource_access.<azp>.roles}), with fallback to legacy Cognito {@code cognito:groups}.
 * {@code FAM:} bookkeeping entries are ignored. Provider authority is derived from {@code
 * identity_provider}/{@code idp} with fallback to legacy {@code custom:idp_name}; FAM BCSC
 * aliases ({@code ca.bc.gov.flnr.fam.*}) normalize to {@code BCSC}.
 */
@Slf4j
public class GrantedAuthoritiesConverter
    implements Converter<Jwt, Collection<GrantedAuthority>> {

  static final String CLAIM_CLIENT_ROLES = "client_roles";
  static final String CLAIM_RESOURCE_ACCESS = "resource_access";
  static final String CLAIM_AZP = "azp";
  static final String CLAIM_IDENTITY_PROVIDER = "identity_provider";
  static final String CLAIM_IDP = "idp";
  static final String CLAIM_CUSTOM_IDP_NAME = "custom:idp_name";
  static final String CLAIM_COGNITO_GROUPS = "cognito:groups";
  static final String FAM_EXPIRY_PREFIX = "FAM:";
  static final String FAM_BCSC_PREFIX = "ca.bc.gov.flnr.fam.";

  private final String configuredClientId;

  /** Creates a converter with no configured client id; {@code azp} claim is used for fallback. */
  public GrantedAuthoritiesConverter() {
    this(StringUtils.EMPTY);
  }

  /**
   * Creates a converter with a configured client id used as fallback when resolving {@code
   * resource_access.<client>.roles}.
   *
   * @param configuredClientId configured OAuth2 client id, may be blank
   */
  public GrantedAuthoritiesConverter(String configuredClientId) {
    this.configuredClientId = StringUtils.defaultString(configuredClientId);
  }

  /**
   * Converts the token claims into granted authorities.
   *
   * @param jwt the token to convert
   * @return the extracted authorities
   */
  @Override
  public Collection<GrantedAuthority> convert(Jwt jwt) {
    return Stream.concat(loadRoles(jwt).stream(), loadRoleFromIdp(jwt).stream()).toList();
  }

  /**
   * Loads role authorities from Keycloak/CSS role claims with legacy Cognito fallback.
   *
   * @param jwt the token to inspect
   * @return role authorities
   */
  private List<GrantedAuthority> loadRoles(Jwt jwt) {
    List<String> roles = readClaimRoles(jwt);
    return roles.stream()
        .filter(StringUtils::isNotBlank)
        .filter(role -> !role.startsWith(FAM_EXPIRY_PREFIX))
        .map(role -> role.toUpperCase(Locale.ROOT))
        .map(role -> "ROLE_" + role)
        .map(SimpleGrantedAuthority::new)
        .map(GrantedAuthority.class::cast)
        .toList();
  }

  private List<String> readClaimRoles(Jwt jwt) {
    List<String> clientRoles = readStringList(jwt.getClaims().get(CLAIM_CLIENT_ROLES));
    if (!clientRoles.isEmpty()) {
      return clientRoles;
    }

    List<String> resourceAccessRoles = readResourceAccessRoles(jwt);
    if (!resourceAccessRoles.isEmpty()) {
      return resourceAccessRoles;
    }

    return readStringList(jwt.getClaims().get(CLAIM_COGNITO_GROUPS));
  }

  private List<String> readResourceAccessRoles(Jwt jwt) {
    Object resourceAccessObj = jwt.getClaims().get(CLAIM_RESOURCE_ACCESS);
    if (!(resourceAccessObj instanceof Map<?, ?> resourceAccess)) {
      return List.of();
    }

    for (String clientKey : resolveClientKeys(jwt)) {
      Object clientObj = resourceAccess.get(clientKey);
      if (clientObj instanceof Map<?, ?> client) {
        List<String> roles = readStringList(client.get("roles"));
        if (!roles.isEmpty()) {
          return roles;
        }
      }
    }
    return List.of();
  }

  private List<String> resolveClientKeys(Jwt jwt) {
    List<String> keys = new ArrayList<>();
    String azp = jwt.getClaimAsString(CLAIM_AZP);
    if (StringUtils.isNotBlank(azp)) {
      keys.add(azp);
    }
    if (StringUtils.isNotBlank(configuredClientId) && !configuredClientId.equals(azp)) {
      keys.add(configuredClientId);
    }
    return keys;
  }

  private static List<String> readStringList(Object claim) {
    if (!(claim instanceof List<?> entries)) {
      return List.of();
    }
    return entries.stream()
        .filter(Objects::nonNull)
        .map(Object::toString)
        .toList();
  }

  /**
   * Loads an authority from the identity provider claim.
   *
   * <p>Checks {@code identity_provider}, then {@code idp}, then legacy {@code custom:idp_name}.
   *
   * @param jwt the token to inspect
   * @return a single authority derived from the claim, or a fallback {@code ROLE_NONE_USER}
   *     authority when the claim is missing
   */
  private List<GrantedAuthority> loadRoleFromIdp(Jwt jwt) {
    String idp = resolveIdpName(jwt);
    if (StringUtils.isBlank(idp)) {
      idp = "none";
    }
    String normalized = normalizeIdp(idp);
    return List.of(new SimpleGrantedAuthority("ROLE_" + normalized + "_USER"));
  }

  private String resolveIdpName(Jwt jwt) {
    return Stream.of(CLAIM_IDENTITY_PROVIDER, CLAIM_IDP, CLAIM_CUSTOM_IDP_NAME)
        .map(jwt.getClaims()::get)
        .filter(Objects::nonNull)
        .map(Object::toString)
        .filter(StringUtils::isNotBlank)
        .findFirst()
        .orElse(StringUtils.EMPTY);
  }

  private String normalizeIdp(String idp) {
    String value = idp.trim();
    if (value.toLowerCase(Locale.ROOT).startsWith(FAM_BCSC_PREFIX)) {
      return "BCSC";
    }
    if ("bcsc".equalsIgnoreCase(value)) {
      return "BCSC";
    }
    if ("idir".equalsIgnoreCase(value) || "azureidir".equalsIgnoreCase(value)) {
      return "IDIR";
    }
    if ("bceidbusiness".equalsIgnoreCase(value)) {
      return "BCEIDBUSINESS";
    }
    return value.toUpperCase(Locale.ROOT);
  }
}