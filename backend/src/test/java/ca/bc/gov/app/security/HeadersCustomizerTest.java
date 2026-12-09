package ca.bc.gov.app.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.web.server.SecurityWebFilterChain;
import org.springframework.security.web.server.WebFilterChainProxy;

@DisplayName("Unit Test | HeadersCustomizer")
class HeadersCustomizerTest {

  @Test
  @DisplayName("Should set cross-origin and security headers")
  void shouldSetCrossOriginAndSecurityHeaders() {
    HeadersCustomizer customizer = new HeadersCustomizer();
    customizer.selfUri = "https://nr-forest-client-test-backend.apps.silver.devops.gov.bc.ca";
    customizer.environment = "PROD";

    ServerHttpSecurity http = ServerHttpSecurity.http();
    http.headers(customizer::customize);
    SecurityWebFilterChain chain = http.build();

    MockServerWebExchange exchange = MockServerWebExchange.from(
        MockServerHttpRequest.get("/api/clients").build()
    );

    new WebFilterChainProxy(chain)
        .filter(exchange, e -> e.getResponse().setComplete())
        .block();

    assertThat(exchange.getResponse().getHeaders().getFirst("Cross-Origin-Opener-Policy"))
        .isEqualTo("same-origin");
    assertThat(exchange.getResponse().getHeaders().getFirst("Cross-Origin-Embedder-Policy"))
        .isEqualTo("require-corp");
    assertThat(exchange.getResponse().getHeaders().getFirst("Cross-Origin-Resource-Policy"))
        .isEqualTo("cross-origin");
    assertThat(exchange.getResponse().getHeaders().getFirst("Content-Security-Policy"))
        .contains("default-src 'none'");
  }
}
