package ca.bc.gov.app.configuration;

import ca.bc.gov.app.ApplicationConstant;
import ca.bc.gov.app.security.ApiAuthorizationCustomizer;
import ca.bc.gov.app.security.CorsCustomizer;
import ca.bc.gov.app.security.CsrfCustomizer;
import ca.bc.gov.app.security.HeadersCustomizer;
import ca.bc.gov.app.security.Oauth2Customizer;
import java.util.List;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.reactive.EnableWebFluxSecurity;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.MapReactiveUserDetailsService;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusReactiveJwtDecoder;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;
import org.springframework.security.web.server.SecurityWebFilterChain;

/**
 * This class configures the security settings for the application. It uses the @Configuration
 * annotation to indicate that it is a configuration class. It uses the @EnableWebFluxSecurity
 * annotation to enable Spring Security's reactive features.
 */
@Configuration
@EnableWebFluxSecurity
public class SecurityConfiguration {

  /**
   * This method is a Spring Bean that configures the Spring Security filter chain. The filter chain
   * is a mechanism that Spring Security uses to apply security features to HTTP requests.
   *
   * <p>The application-specific customizers are applied explicitly here instead of being exposed as
   * generic {@code Customizer<T>} beans. Spring Security 7 auto-applies generic customizer beans
   * reflectively while creating the {@link ServerHttpSecurity} bean; keeping this wiring explicit
   * makes startup deterministic and avoids native/AOT failures during ServerHttpSecurity creation.
   *
   * @param http The ServerHttpSecurity instance that is used to build the security filter chain.
   * @param headersCustomizer customizes security response headers.
   * @param corsCustomizer customizes CORS.
   * @param csrfCustomizer customizes CSRF handling.
   * @param oauth2Customizer customizes JWT resource-server authentication.
   * @param apiAuthorizationCustomizer customizes endpoint authorization rules.
   * @return The configured SecurityWebFilterChain.
   */
  @Bean
  SecurityWebFilterChain springSecurityFilterChain(
      ServerHttpSecurity http,
      HeadersCustomizer headersCustomizer,
      CorsCustomizer corsCustomizer,
      CsrfCustomizer csrfCustomizer,
      Oauth2Customizer oauth2Customizer,
      ApiAuthorizationCustomizer apiAuthorizationCustomizer) {
    http.headers(headersCustomizer::customize)
        .cors(corsCustomizer::customize)
        .csrf(csrfCustomizer::customize)
        .oauth2ResourceServer(oauth2Customizer::customize)
        .authorizeExchange(apiAuthorizationCustomizer::customize)
        .httpBasic(Customizer.withDefaults());

    return http.build();
  }

  /**
   * Creates a {@link ReactiveJwtDecoder} configured for Keycloak/CSS JWT validation.
   *
   * <p>Validates issuer, timestamp/signature (via JWKS), and {@code azp} against the configured
   * client id.
   *
   * @param issuerUri expected JWT issuer URI
   * @param jwkSetUri JWKS URI used to verify token signatures
   * @param expectedClientId expected {@code azp} client id
   * @return configured reactive JWT decoder
   */
  @Bean
  public ReactiveJwtDecoder jwtDecoder(
      @Value("${spring.security.oauth2.resourceserver.jwt.issuer-uri}") String issuerUri,
      @Value("${spring.security.oauth2.resourceserver.jwt.jwk-set-uri}") String jwkSetUri,
      @Value("${spring.security.oauth2.resourceserver.jwt.client-id}") String expectedClientId) {
    NimbusReactiveJwtDecoder decoder = NimbusReactiveJwtDecoder.withJwkSetUri(jwkSetUri).build();
    OAuth2TokenValidator<Jwt> validator =
        new DelegatingOAuth2TokenValidator<>(
            JwtValidators.createDefaultWithIssuer(issuerUri),
            new AzpClientIdValidator(expectedClientId));
    decoder.setJwtValidator(validator);
    return decoder;
  }

  /** Validates that the token was issued for the configured client via {@code azp}. */
  static final class AzpClientIdValidator implements OAuth2TokenValidator<Jwt> {

    private final String expectedClientId;

    AzpClientIdValidator(String expectedClientId) {
      this.expectedClientId = StringUtils.defaultString(expectedClientId);
    }

    @Override
    public OAuth2TokenValidatorResult validate(Jwt token) {
      if (StringUtils.isNotBlank(expectedClientId)
          && expectedClientId.equals(token.getClaimAsString("azp"))) {
        return OAuth2TokenValidatorResult.success();
      }
      return OAuth2TokenValidatorResult.failure(
          new OAuth2Error("invalid_token", "Token azp is not authorized", null));
    }
  }

  /**
   * This method creates a MapReactiveUserDetailsService bean. The MapReactiveUserDetailsService is
   * used to load user details in a reactive context. It is configured with the service accounts
   * from the ForestClientConfiguration.
   *
   * @param configuration The configuration object that contains the service accounts.
   * @return The configured MapReactiveUserDetailsService.
   */
  @Bean
  public MapReactiveUserDetailsService userDetailsService(ForestClientConfiguration configuration) {
    return new MapReactiveUserDetailsService(
        configuration.getSecurity().getServiceAccounts().stream()
            .peek(
                serviceAccount -> {
                  if (StringUtils.isBlank(serviceAccount.secret())) {
                    throw new IllegalStateException(
                        "Service account secret is not configured (set"
                            + " PROCESSOR_SERVICE_ACCOUNT_SECRET)");
                  }
                })
            .map(
                serviceAccount ->
                    new User(
                        serviceAccount.name(),
                        String.format("{noop}%s", serviceAccount.secret()),
                        List.of(
                            new SimpleGrantedAuthority(
                                "ROLE_" + ApplicationConstant.USERTYPE_SERVICE_USER))))
            .map(UserDetails.class::cast)
            .toList());
  }
}
