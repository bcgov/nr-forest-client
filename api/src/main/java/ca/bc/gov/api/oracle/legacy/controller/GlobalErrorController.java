package ca.bc.gov.api.oracle.legacy.controller;

import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.BooleanUtils;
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

/** Handles uncaught reactive web errors and renders JSON error responses. */
@RestControllerAdvice
@ControllerAdvice
@Slf4j
@Component
@Order(-2)
public class GlobalErrorController extends AbstractErrorWebExceptionHandler {

  private static final String AUTOCOMPLETE_PATH = "/api/clients/search/autocomplete";

  /**
   * Creates the global error controller.
   *
   * @param errorAttributes the reactive error attributes
   * @param webProperties the web configuration properties
   * @param applicationContext the Spring application context
   * @param configurer the codec configurer used to write responses
   */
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
    String errorMessage = exception.getMessage();
    HttpStatusCode errorStatus = HttpStatus.INTERNAL_SERVER_ERROR;

    if (exception instanceof ResponseStatusException responseStatusException) {
      errorMessage = responseStatusException.getReason();
      errorStatus = responseStatusException.getStatusCode();
    }

    errorMessage =
        BooleanUtils.toString(StringUtils.isBlank(errorMessage), StringUtils.EMPTY, errorMessage);

    return ServerResponse.status(errorStatus)
        .contentType(MediaType.APPLICATION_JSON)
        .body(BodyInserters.fromValue(errorMessage));
  }

  @Override
  protected void logError(ServerRequest request, ServerResponse response, Throwable throwable) {
    boolean autocomplete = request.requestPath().pathWithinApplication().value()
        .endsWith(AUTOCOMPLETE_PATH);
    if (autocomplete) {
      // Never attach the throwable here: WebFlux can suppress a checkpoint
      // carrying the full request URI, including the ?value= search term.
      log.error(
          "Error handling request {} {} status={} exception={}",
          request.method(),
          request.requestPath(),
          response.statusCode(),
          throwable.getClass().getName());
      return;
    }
    log.error(
        "Error handling request {} {} status={} exception={}",
        request.method(),
        request.requestPath(),
        response.statusCode(),
        throwable.getClass().getName(),
        throwable);
  }
}
