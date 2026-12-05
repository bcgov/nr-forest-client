package ca.bc.gov.app.configuration;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;

@DisplayName("Unit Test | SecurityConfiguration AZP Validator")
class SecurityConfigurationAzpValidatorTest {

  @Test
  @DisplayName("validate should accept token with matching azp")
  void shouldAcceptMatchingAzp() {
    SecurityConfiguration.AzpClientIdValidator validator =
        new SecurityConfiguration.AzpClientIdValidator("client-forest-client-management-6732");

    OAuth2TokenValidatorResult result = validator.validate(jwtWithClaims(
        Map.of("azp", "client-forest-client-management-6732")));

    assertFalse(result.hasErrors());
  }

  @Test
  @DisplayName("validate should reject token with wrong azp")
  void shouldRejectWrongAzp() {
    SecurityConfiguration.AzpClientIdValidator validator =
        new SecurityConfiguration.AzpClientIdValidator("client-forest-client-management-6732");

    OAuth2TokenValidatorResult result = validator.validate(jwtWithClaims(
        Map.of("azp", "wrong-client")));

    assertTrue(result.hasErrors());
  }

  @Test
  @DisplayName("validate should reject token with missing azp")
  void shouldRejectMissingAzp() {
    SecurityConfiguration.AzpClientIdValidator validator =
        new SecurityConfiguration.AzpClientIdValidator("client-forest-client-management-6732");

    OAuth2TokenValidatorResult result = validator.validate(jwtWithClaims(
        Map.of("sub", "test-user")));

    assertTrue(result.hasErrors());
  }

  private Jwt jwtWithClaims(Map<String, Object> claims) {
    return new Jwt(
        "token-value",
        Instant.now(),
        Instant.now().plusSeconds(300),
        Map.of("alg", "RS256", "typ", "JWT"),
        claims
    );
  }
}