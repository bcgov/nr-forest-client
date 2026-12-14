package ca.bc.gov.app.util;

import static ca.bc.gov.app.ApplicationConstant.FIRST_NAME;
import static ca.bc.gov.app.ApplicationConstant.LAST_NAME;

import ca.bc.gov.app.ApplicationConstant;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.MDC;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

/**
 * This is a utility class for handling JWT principals. It provides methods to extract various
 * attributes from a JwtAuthenticationToken object. The class is designed with a private constructor
 * to prevent instantiation.
 *
 * <p>Claim extraction is Keycloak/CSS-first with backward-compatible fallbacks to legacy Cognito
 * custom claims. Unknown/missing claims are handled defensively and return empty strings/sets.
 */
@NoArgsConstructor(access = lombok.AccessLevel.PRIVATE)
public class JwtPrincipalUtil {

  static final String CLAIM_IDENTITY_PROVIDER = "identity_provider";
  static final String CLAIM_IDP = "idp";
  static final String CLAIM_CUSTOM_IDP_NAME = "custom:idp_name";
  static final String CLAIM_IDIR_USERNAME = "idir_username";
  static final String CLAIM_IDIR_USER_GUID = "idir_user_guid";
  static final String CLAIM_CUSTOM_IDP_USERNAME = "custom:idp_username";
  static final String CLAIM_CUSTOM_IDP_USER_ID = "custom:idp_user_id";
  static final String CLAIM_BCEID_USERNAME = "bceid_username";
  static final String CLAIM_BCEID_USER_GUID = "bceid_user_guid";
  static final String CLAIM_BCEID_BUSINESS_NAME = "bceid_business_name";
  static final String CLAIM_CUSTOM_IDP_BUSINESS_NAME = "custom:idp_business_name";
  static final String CLAIM_BCEID_BUSINESS_GUID = "bceid_business_guid";
  static final String CLAIM_CUSTOM_IDP_BUSINESS_ID = "custom:idp_business_id";
  static final String CLAIM_DISPLAY_NAME = "display_name";
  static final String CLAIM_CUSTOM_IDP_DISPLAY_NAME = "custom:idp_display_name";
  static final String CLAIM_PREFERRED_USERNAME = "preferred_username";
  static final String CLAIM_CLIENT_ROLES = "client_roles";
  static final String CLAIM_COGNITO_GROUPS = "cognito:groups";
  static final String CLAIM_RESOURCE_ACCESS = "resource_access";
  static final String CLAIM_AZP = "azp";
  static final String FAM_BCSC_PREFIX = "ca.bc.gov.flnr.fam.";
  static final String FAM_EXPIRY_PREFIX = "FAM:";

  /**
   * Retrieves the provider of the JWT token from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the provider is to be extracted.
   * @return The provider of the JWT token in uppercase, or an empty string if the provider is
   *     blank.
   */
  public static String getProvider(JwtAuthenticationToken principal) {
    return getProviderValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the provider of the JWT token from the given Jwt principal.
   *
   * @param principal Jwt object from which the provider is to be extracted.
   * @return The provider of the JWT token in uppercase, or an empty string if the provider is
   *     blank.
   */
  public static String getProvider(Jwt principal) {
    return getProviderValue(principal.getClaims());
  }

  /**
   * Retrieves the user ID from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the user ID is to be extracted.
   * @return The user ID prefixed with the provider and a backslash, or an empty string if blank.
   */
  public static String getUserId(JwtAuthenticationToken principal) {
    return getUserIdValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the user ID from the given Jwt principal.
   *
   * @param principal Jwt object from which the user ID is to be extracted.
   * @return The user ID prefixed with the provider and a backslash, or an empty string if blank.
   */
  public static String getUserId(Jwt principal) {
    return getUserIdValue(principal.getClaims());
  }

  /**
   * Retrieves the business ID from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the business ID is to be extracted.
   * @return The business ID, or an empty string if the business ID is blank.
   */
  public static String getBusinessId(JwtAuthenticationToken principal) {
    return getBusinessIdValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the business ID from the given Jwt principal.
   *
   * @param principal Jwt object from which the business ID is to be extracted.
   * @return The business ID, or an empty string if the business ID is blank.
   */
  public static String getBusinessId(Jwt principal) {
    return getBusinessIdValue(principal.getClaims());
  }

  /**
   * Retrieves the business name from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the business name is to be extracted.
   * @return The business name, or an empty string if the business name is blank.
   */
  public static String getBusinessName(JwtAuthenticationToken principal) {
    return getBusinessNameValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the business name from the given Jwt principal.
   *
   * @param principal Jwt object from which the business name is to be extracted.
   * @return The business name, or an empty string if the business name is blank.
   */
  public static String getBusinessName(Jwt principal) {
    return getBusinessNameValue(principal.getClaims());
  }

  /**
   * Retrieves the email from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the email is to be extracted.
   * @return The email, or an empty string if the email is blank.
   */
  public static String getEmail(JwtAuthenticationToken principal) {
    return getEmailValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the email from the given Jwt principal.
   *
   * @param principal Jwt object from which the email is to be extracted.
   * @return The email, or an empty string if the email is blank.
   */
  public static String getEmail(Jwt principal) {
    return getEmailValue(principal.getClaims());
  }

  /**
   * Retrieves the display/full name from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the display name is to be extracted.
   * @return The display name, or computed name, or an empty string if blank.
   */
  public static String getName(JwtAuthenticationToken principal) {
    return getNameValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the display/full name from the given Jwt principal.
   *
   * @param principal Jwt object from which the display name is to be extracted.
   * @return The display name, or computed name, or an empty string if blank.
   */
  public static String getName(Jwt principal) {
    return getNameValue(principal.getClaims());
  }

  /**
   * Retrieves the last name from the given JwtAuthenticationToken principal.
   *
   * @param principal JwtAuthenticationToken object from which the last name is to be extracted.
   * @return The last name or an empty string if the last name is blank.
   */
  public static String getLastName(JwtAuthenticationToken principal) {
    return getLastNameValue(principal.getTokenAttributes());
  }

  /**
   * Retrieves the last name from the given Jwt principal.
   *
   * @param principal Jwt object from which the last name is to be extracted.
   * @return The last name or an empty string if the last name is blank.
   */
  public static String getLastName(Jwt principal) {
    return getLastNameValue(principal.getClaims());
  }

  /**
   * Retrieves groups from the given JwtAuthenticationToken.
   *
   * <p>Checks {@code client_roles}, then {@code resource_access.<azp>.roles}, then legacy {@code
   * cognito:groups}. {@code FAM:} entries are filtered out.
   *
   * @param jwtPrincipal JwtAuthenticationToken containing token attributes.
   * @return A set of group names, or an empty set if not present.
   */
  public static Set<String> getGroups(JwtAuthenticationToken jwtPrincipal) {
    if (jwtPrincipal == null || jwtPrincipal.getTokenAttributes() == null) {
      return Collections.emptySet();
    }
    return getClaimGroups(jwtPrincipal.getTokenAttributes());
  }

  /**
   * Retrieves groups from the given Jwt.
   *
   * <p>Checks {@code client_roles}, then {@code resource_access.<azp>.roles}, then legacy {@code
   * cognito:groups}. {@code FAM:} entries are filtered out.
   *
   * @param jwtPrincipal Jwt containing claims.
   * @return A set of group names, or an empty set if not present.
   */
  public static Set<String> getGroups(Jwt jwtPrincipal) {
    if (jwtPrincipal == null || jwtPrincipal.getClaims() == null) {
      return Collections.emptySet();
    }
    return getClaimGroups(jwtPrincipal.getClaims());
  }

  /**
   * Converts a comma-separated string of roles into a set of roles.
   *
   * @return A set of roles.
   */
  public static Set<String> getRoles() {
    String roleCsv = MDC.get(ApplicationConstant.MDC_USERROLES);
    if (StringUtils.isNotBlank(roleCsv)) {
      return Set.of(roleCsv.split(","));
    }
    return Set.of();
  }

  private static Set<String> getClaimGroups(Map<String, Object> tokenAttributes) {
    List<String> roles = readClaimRoles(tokenAttributes);
    if (roles.isEmpty()) {
      return Collections.emptySet();
    }
    return roles.stream()
        .filter(StringUtils::isNotBlank)
        .filter(role -> !role.startsWith(FAM_EXPIRY_PREFIX))
        .collect(Collectors.toSet());
  }

  private static List<String> readClaimRoles(Map<String, Object> claims) {
    List<String> clientRoles = readStringList(claims.get(CLAIM_CLIENT_ROLES));
    if (!clientRoles.isEmpty()) {
      return clientRoles;
    }

    List<String> resourceAccessRoles = readResourceAccessRoles(claims);
    if (!resourceAccessRoles.isEmpty()) {
      return resourceAccessRoles;
    }

    return readStringList(claims.get(CLAIM_COGNITO_GROUPS));
  }

  private static List<String> readResourceAccessRoles(Map<String, Object> claims) {
    if (!(claims.get(CLAIM_RESOURCE_ACCESS) instanceof Map<?, ?> resourceAccess)) {
      return List.of();
    }
    String azp = getClaimValue(claims, CLAIM_AZP);
    if (StringUtils.isBlank(azp)) {
      return List.of();
    }
    if (!(resourceAccess.get(azp) instanceof Map<?, ?> client)) {
      return List.of();
    }
    return readStringList(client.get("roles"));
  }

  private static List<String> readStringList(Object claim) {
    if (!(claim instanceof List<?> entries)) {
      return List.of();
    }
    return entries.stream().filter(Objects::nonNull).map(Object::toString).toList();
  }

  private static String getClaimValue(Map<String, Object> claims, String claimName) {
    Object value = claims.get(claimName);
    if (value == null) {
      return StringUtils.EMPTY;
    }
    return value.toString();
  }

  private static String getProviderValue(Map<String, Object> claims) {
    String provider =
        Stream.of(CLAIM_IDENTITY_PROVIDER, CLAIM_IDP, CLAIM_CUSTOM_IDP_NAME)
            .map(name -> getClaimValue(claims, name))
            .filter(StringUtils::isNotBlank)
            .findFirst()
            .orElse(StringUtils.EMPTY);

    if (StringUtils.isBlank(provider)) {
      return StringUtils.EMPTY;
    }

    String normalized = provider.trim();
    String lower = normalized.toLowerCase(Locale.ROOT);
    if (lower.startsWith(FAM_BCSC_PREFIX) || "bcsc".equals(lower)) {
      return "BCSC";
    }
    if ("idir".equals(lower) || "azureidir".equals(lower)) {
      return "IDIR";
    }
    if ("bceidbusiness".equals(lower)) {
      return "BCEIDBUSINESS";
    }
    return normalized.toUpperCase(Locale.ROOT);
  }

  private static String getBusinessNameValue(Map<String, Object> claims) {
    return Stream.of(CLAIM_BCEID_BUSINESS_NAME, CLAIM_CUSTOM_IDP_BUSINESS_NAME)
        .map(name -> getClaimValue(claims, name))
        .filter(StringUtils::isNotBlank)
        .findFirst()
        .orElse(StringUtils.EMPTY);
  }

  private static String getUserIdValue(Map<String, Object> claims) {
    String provider = getProviderValue(claims);
    if (StringUtils.isBlank(provider)) {
      return StringUtils.EMPTY;
    }

    String userId =
        Stream.of(
                getClaimValue(claims, CLAIM_IDIR_USERNAME),
                getClaimValue(claims, CLAIM_IDIR_USER_GUID),
                getClaimValue(claims, CLAIM_BCEID_USERNAME),
                getClaimValue(claims, CLAIM_BCEID_USER_GUID),
                getClaimValue(claims, CLAIM_CUSTOM_IDP_USERNAME),
                getClaimValue(claims, CLAIM_CUSTOM_IDP_USER_ID),
                getClaimValue(claims, CLAIM_PREFERRED_USERNAME))
            .filter(StringUtils::isNotBlank)
            .findFirst()
            .orElse(StringUtils.EMPTY);

    if (StringUtils.isBlank(userId)) {
      return StringUtils.EMPTY;
    }
    return provider + "\\" + userId;
  }

  private static String getBusinessIdValue(Map<String, Object> claims) {
    return Stream.of(CLAIM_BCEID_BUSINESS_GUID, CLAIM_CUSTOM_IDP_BUSINESS_ID)
        .map(name -> getClaimValue(claims, name))
        .filter(StringUtils::isNotBlank)
        .findFirst()
        .orElse(StringUtils.EMPTY);
  }

  private static String getEmailValue(Map<String, Object> claims) {
    return getClaimValue(claims, "email");
  }

  private static String getDisplayNameValue(Map<String, Object> claims) {
    return Stream.of(CLAIM_DISPLAY_NAME, CLAIM_CUSTOM_IDP_DISPLAY_NAME)
        .map(name -> getClaimValue(claims, name))
        .filter(StringUtils::isNotBlank)
        .findFirst()
        .orElse(StringUtils.EMPTY);
  }

  private static Map<String, String> processName(Map<String, Object> claims) {
    Map<String, String> additionalInfo = new HashMap<>();

    additionalInfo.put("businessName", getBusinessNameValue(claims));

    String firstName = getClaimValue(claims, "given_name");
    String lastName = getClaimValue(claims, "family_name");

    boolean useDisplayName =
        "bceidbusiness".equals(getProviderValue(claims))
            || (firstName.isEmpty() && lastName.isEmpty());
    if (useDisplayName) {
      Map<String, String> names =
          ClientMapper.parseName(getDisplayNameValue(claims), getProviderValue(claims));
      firstName = names.getOrDefault(FIRST_NAME, StringUtils.EMPTY);
      lastName = names.getOrDefault(LAST_NAME, StringUtils.EMPTY);
    }

    additionalInfo.put(FIRST_NAME, firstName.trim());
    additionalInfo.put(LAST_NAME, lastName.trim());
    additionalInfo.put("fullName", String.join(" ", firstName, lastName).trim());

    return additionalInfo;
  }

  private static String getLastNameValue(Map<String, Object> claims) {
    return processName(claims).get(LAST_NAME);
  }

  private static String getNameValue(Map<String, Object> claims) {
    return processName(claims).get("fullName");
  }
}
