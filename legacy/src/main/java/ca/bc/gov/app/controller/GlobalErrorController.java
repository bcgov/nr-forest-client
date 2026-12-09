package ca.bc.gov.app.controller;

import jakarta.validation.ConstraintViolationException;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.boot.autoconfigure.web.WebProperties;
import org.springframework.boot.webflux.autoconfigure.error.AbstractErrorWebExceptionHandler;
import org.springframework.boot.webflux.error.ErrorAttributes;
import org.springframework.context.ApplicationContext;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerCodecConfigurer;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.server.RequestPredicates;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.RouterFunctions;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;
import org.springframework.web.server.ResponseStatusException;
import reactor.core.publisher.Mono;

/** Global error handler for WebFlux requests in the legacy application. */
@RestControllerAdvice
@ControllerAdvice
@Slf4j
@Component
@Order(-2)
public class GlobalErrorController extends AbstractErrorWebExceptionHandler {

  private static final String GENERIC_ERROR_MESSAGE = "An unexpected error occurred";
  private static final String INVALID_REQUEST_MESSAGE = "Invalid request";

  public GlobalErrorController(
      ErrorAttributes errorAttributes,
      WebProperties webProperties,
      ApplicationContext applicationContext,
      ServerCodecConfigurer configurer) {
    super(errorAttributes, webProperties.getResources(), applicationContext);
    this.setMessageWriters(configurer.getWriters());
  }

  @Override
  protected RouterFunction<ServerResponse> getRoutingFunction(ErrorAttributes errorAttributes) {
    return RouterFunctions.route(
        RequestPredicates.all(), request -> renderErrorResponse(request, errorAttributes));
  }

  private Mono<ServerResponse> renderErrorResponse(
      ServerRequest request, ErrorAttributes errorAttributes) {

    Throwable exception = errorAttributes.getError(request).fillInStackTrace();
    String errorMessage = GENERIC_ERROR_MESSAGE;
    HttpStatusCode errorStatus = HttpStatus.INTERNAL_SERVER_ERROR;

    log.error(
        "An error was generated during request for {} {}",
        request.method(),
        request.requestPath(),
        exception);

    if (exception instanceof ResponseStatusException responseStatusException) {
      // Reasons are authored by the application and are considered public
      errorMessage = responseStatusException.getReason();
      errorStatus = responseStatusException.getStatusCode();
    } else if (exception instanceof ConstraintViolationException) {
      // Violation messages echo rejected input; they are logged above, never returned
      errorMessage = INVALID_REQUEST_MESSAGE;
      errorStatus = HttpStatus.BAD_REQUEST;
    }

    if (StringUtils.isBlank(errorMessage)) {
      errorMessage = GENERIC_ERROR_MESSAGE;
    }

    log.error("{} - {}", errorStatus, exception.getClass().getName());

    return ServerResponse.status(errorStatus)
        .contentType(MediaType.APPLICATION_JSON)
        .body(BodyInserters.fromValue(errorMessage));
  }
}
