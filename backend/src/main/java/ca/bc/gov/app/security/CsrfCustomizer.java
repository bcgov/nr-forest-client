package ca.bc.gov.app.security;

import lombok.RequiredArgsConstructor;
import org.springframework.security.config.web.server.ServerHttpSecurity.CsrfSpec;
import org.springframework.security.web.server.csrf.CookieServerCsrfTokenRepository;
import org.springframework.stereotype.Component;

/**
 * This class is a customizer for CSRF (Cross-Site Request Forgery) protection in a Spring Security context.
 * It is annotated with @Component, meaning it is a Spring-managed bean and will be automatically detected and instantiated by Spring.
 * It is also annotated with @RequiredArgsConstructor, a Lombok annotation that generates a constructor requiring all final fields.
 * In this case, the constructor will require an instance of CookieCsrfRequestAttributeHandler.
 */
@Component
@RequiredArgsConstructor
public class CsrfCustomizer {

  /**
   * This is a final field of type CookieCsrfRequestAttributeHandler.
   * It is used to handle CSRF token requests.
   */
  private final CookieCsrfRequestAttributeHandler cookieCsrfRequestAttributeHandler;

  /**
   * Customizes CSRF protection for the SPA/WebFlux application.
   *
   * <p>The CSRF token is stored in a cookie that client-side code can read so it can echo the token
   * back in a request header. The cookie is hardened with {@code SameSite=Lax}, {@code Secure}, and
   * {@code Path=/} to reduce cross-site leakage while preserving same-site SPA requests.
   *
   * @param csrfSpec The CSRF specification to be customized.
   */
  public void customize(CsrfSpec csrfSpec) {
    CookieServerCsrfTokenRepository repository =
        CookieServerCsrfTokenRepository.withHttpOnlyFalse();
    repository.setCookieCustomizer(
        cookie -> cookie.sameSite("Lax").secure(true).path("/"));
    csrfSpec
        .csrfTokenRepository(repository)
        .csrfTokenRequestHandler(cookieCsrfRequestAttributeHandler);
  }

}