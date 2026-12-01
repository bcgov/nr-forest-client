package ca.bc.gov.app.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.RETURNS_SELF;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.web.server.ServerHttpSecurity.HeaderSpec;
import org.springframework.security.config.web.server.ServerHttpSecurity.HeaderSpec.CrossOriginOpenerPolicySpec;
import org.springframework.security.web.server.header.CrossOriginOpenerPolicyServerHttpHeadersWriter.CrossOriginOpenerPolicy;

@DisplayName("Unit Test | HeadersCustomizer")
class HeadersCustomizerTest {

  @Test
  @DisplayName("Should configure cross-origin opener policy as same-origin")
  void shouldConfigureCrossOriginOpenerPolicy() {
    HeadersCustomizer customizer = new HeadersCustomizer();
    customizer.selfUri = "http://localhost:8080";
    customizer.environment = "PROD";

    HeaderSpec headerSpec = mock(HeaderSpec.class, RETURNS_SELF);
    customizer.customize(headerSpec);

    @SuppressWarnings("unchecked")
    ArgumentCaptor<Customizer<CrossOriginOpenerPolicySpec>> captor =
        ArgumentCaptor.forClass(Customizer.class);
    verify(headerSpec).crossOriginOpenerPolicy(captor.capture());

    CrossOriginOpenerPolicySpec coopSpec = mock(CrossOriginOpenerPolicySpec.class);
    captor.getValue().customize(coopSpec);

    ArgumentCaptor<CrossOriginOpenerPolicy> policyCaptor =
        ArgumentCaptor.forClass(CrossOriginOpenerPolicy.class);
    verify(coopSpec).policy(policyCaptor.capture());
    assertThat(policyCaptor.getValue()).isEqualTo(CrossOriginOpenerPolicy.SAME_ORIGIN);
  }
}
