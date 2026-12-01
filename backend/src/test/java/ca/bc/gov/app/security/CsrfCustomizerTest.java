package ca.bc.gov.app.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.RETURNS_SELF;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.web.server.csrf.CookieServerCsrfTokenRepository;
import org.springframework.security.web.server.csrf.CsrfToken;
import org.springframework.security.web.server.csrf.DefaultCsrfToken;

@DisplayName("Unit Test | CsrfCustomizer")
class CsrfCustomizerTest {

  @Test
  @DisplayName("Should harden CSRF cookie with SameSite, Secure, and root path")
  void shouldHardenCsrfCookie() {
    CookieCsrfRequestAttributeHandler requestHandler =
        mock(CookieCsrfRequestAttributeHandler.class);
    CsrfCustomizer customizer = new CsrfCustomizer(requestHandler);
    ServerHttpSecurity.CsrfSpec csrfSpec = mock(ServerHttpSecurity.CsrfSpec.class, RETURNS_SELF);

    customizer.customize(csrfSpec);

    ArgumentCaptor<CookieServerCsrfTokenRepository> repositoryCaptor =
        ArgumentCaptor.forClass(CookieServerCsrfTokenRepository.class);
    verify(csrfSpec).csrfTokenRepository(repositoryCaptor.capture());
    verify(csrfSpec).csrfTokenRequestHandler(requestHandler);

    CookieServerCsrfTokenRepository repository = repositoryCaptor.getValue();
    MockServerWebExchange exchange =
        MockServerWebExchange.from(MockServerHttpRequest.get("/"));
    CsrfToken token = new DefaultCsrfToken("X-XSRF-TOKEN", "_csrf", "token-value");

    repository.saveToken(exchange, token).block();

    var cookie = exchange.getResponse().getCookies().getFirst("XSRF-TOKEN");
    assertThat(cookie).isNotNull();
    assertThat(cookie.getValue()).isEqualTo("token-value");
    assertThat(cookie.getSameSite()).isEqualTo("Lax");
    assertThat(cookie.isSecure()).isTrue();
    assertThat(cookie.getPath()).isEqualTo("/");
  }
}
