package ca.bc.gov.api.oracle.legacy.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.web.WebProperties;
import org.springframework.boot.webflux.error.ErrorAttributes;
import org.springframework.context.support.GenericApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.http.codec.ServerCodecConfigurer;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;

@DisplayName("Unit Test | Global Error Controller Logging")
class GlobalErrorControllerTest {

  private static final String OTHER_PATH = "/api/clients/00000001";

  @Test
  @DisplayName("Attaches the throwable for errors outside the autocomplete route")
  void shouldAttachThrowableForNonAutocompleteRequest() {
    GlobalErrorController controller = new GlobalErrorController(
        mock(ErrorAttributes.class),
        new WebProperties(),
        new GenericApplicationContext(),
        ServerCodecConfigurer.create());
    ServerRequest request = ServerRequest.create(
        MockServerWebExchange.from(MockServerHttpRequest.get(OTHER_PATH)),
        ServerCodecConfigurer.create().getReaders());
    ServerResponse response = ServerResponse.status(HttpStatus.INTERNAL_SERVER_ERROR)
        .build()
        .block();
    IllegalStateException failure = new IllegalStateException("diagnostic detail");

    Logger packageLogger = (Logger) LoggerFactory.getLogger("ca.bc.gov.api.oracle.legacy");
    ListAppender<ILoggingEvent> appender = new ListAppender<>();
    appender.start();
    packageLogger.addAppender(appender);
    List<ILoggingEvent> events;
    try {
      controller.logError(request, response, failure);
      events = List.copyOf(appender.list);
    } finally {
      packageLogger.detachAppender(appender);
      appender.stop();
    }

    List<ILoggingEvent> errors = events.stream()
        .filter(event -> Level.ERROR.equals(event.getLevel()))
        .toList();
    assertThat(errors).hasSize(1);
    ILoggingEvent event = errors.get(0);
    assertThat(event.getThrowableProxy()).isNotNull();
    assertThat(event.getThrowableProxy().getClassName())
        .isEqualTo(IllegalStateException.class.getName());
    assertThat(event.getThrowableProxy().getMessage()).contains("diagnostic detail");
    assertThat(event.getFormattedMessage())
        .contains("GET")
        .contains(OTHER_PATH)
        .contains("status=500")
        .contains(IllegalStateException.class.getName());
  }
}
