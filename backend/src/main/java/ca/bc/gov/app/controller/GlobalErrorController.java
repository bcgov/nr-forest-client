package ca.bc.gov.app.controller;

import ca.bc.gov.app.exception.DataMatchException;
import ca.bc.gov.app.exception.SubmissionNotCompletedException;
import ca.bc.gov.app.exception.ValidationException;
import java.util.Arrays;
import java.util.Objects;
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
import org.springframework.security.web.reactive.result.view.CsrfRequestDataValueProcessor;
import org.springframework.security.web.server.csrf.CsrfToken;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.WebClientRequestException;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import org.springframework.web.reactive.function.server.RequestPredicates;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.RouterFunctions;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.Exceptions;
import reactor.core.publisher.Mono;

/**
 * The GlobalErrorController class extends the AbstractErrorWebExceptionHandler class. It is
 * annotated with @RestControllerAdvice, @ControllerAdvice, @Slf4j, @Component, and @Order.
 *
 * @RestControllerAdvice is a convenience annotation that is itself annotated with @ControllerAdvice
 * and @ResponseBody. This annotation is used to assist with exception handling in a @Controller
 * class.
 * @ControllerAdvice is an annotation provided by Spring allowing you to handle exceptions across
 * the whole application, not just an individual controller. You can think of it as an interceptor
 * of exceptions thrown by methods annotated with @RequestMapping and similar.
 * @Slf4j is a simple facade for logging systems allowing the end-user to plug in the desired
 * logging system at deployment time.
 * @Component is an annotation that allows Spring to automatically detect our custom beans.
 * @Order is used to sort the components that Spring should load in the ApplicationContext.
 * <p>
 * The GlobalErrorController class is responsible for handling and routing all the exceptions that
 * occur within the application.
 */
@RestControllerAdvice
@ControllerAdvice
@Slf4j
@Component
@Order(-2)
public class GlobalErrorController extends AbstractErrorWebExceptionHandler {

  private static final String GENERIC_ERROR_MESSAGE = "An unexpected error occurred";
  private static final String GENERIC_UPSTREAM_MESSAGE = "An upstream service is unavailable";
  private static final String GENERIC_TIMEOUT_MESSAGE = "The request could not be completed in time";

  public GlobalErrorController(
      ErrorAttributes errorAttributes,
      WebProperties webProperties,
      ApplicationContext applicationContext,
      ServerCodecConfigurer configurer) {
    super(errorAttributes, webProperties.getResources(), applicationContext);
    this.setMessageWriters(configurer.getWriters());
  }

  /**
   * This method is responsible for routing all requests to the error response rendering method. It
   * overrides the getRoutingFunction method from the AbstractErrorWebExceptionHandler class. The
   * method takes ErrorAttributes as a parameter, which are used to get the error associated with a
   * request. It returns a RouterFunction that routes all requests to the renderErrorResponse
   * method.
   *
   * @param errorAttributes The ErrorAttributes associated with the request.
   * @return A RouterFunction that routes all requests to the renderErrorResponse method.
   */
  @Override
  protected RouterFunction<ServerResponse> getRoutingFunction(ErrorAttributes errorAttributes) {
    return RouterFunctions.route(
        RequestPredicates.all(), request -> renderErrorResponse(request, errorAttributes));
  }

  /**
   * This method is responsible for handling and rendering error responses. It takes a ServerRequest
   * and ErrorAttributes as parameters. The method first retrieves the error associated with the
   * request and logs it. If the error is an instance of ValidationException, it logs the validation
   * errors and returns a response with the status code, reason, and errors from the exception. If
   * the error is not a ValidationException, it checks if it's a ResponseStatusException. If it is,
   * it retrieves the reason and status code from the exception. If the error message is blank, it
   * sets it to an empty string. Finally, it logs the error status and message, and returns a
   * response with the status code and error message.
   *
   * @param request         The ServerRequest that caused the error.
   * @param errorAttributes The ErrorAttributes associated with the request.
   * @return A Mono<ServerResponse> that represents the error response.
   */
  private Mono<ServerResponse> renderErrorResponse(
      ServerRequest request, ErrorAttributes errorAttributes) {

    // Get the error associated with the request. Reactor frequently wraps the original
    // exception (e.g. via Exceptions.propagate/onAssembly, or when it crosses a
    // flatMap/reduce boundary) before it reaches this top-level handler. If we don't unwrap
    // it here, the instanceof checks below (ValidationException, WebClientResponseException,
    // etc.) silently fail to match and the request falls through to a generic 500, even
    // though the real cause carries a perfectly good status code (e.g. 404, 202-related
    // downstream failures). Exceptions.unwrap walks the cause chain until it finds a
    // non-Reactor-internal exception, or returns the original if there's nothing to unwrap.
    Throwable exception = Exceptions.unwrap(errorAttributes.getError(request))
        .fillInStackTrace();

    // If the error is a ValidationException, log the validation errors and return a response with the status code, reason, and errors from the exception
    if (exception instanceof ValidationException validationException) {
      log.error("Failed Validations: {}",
          Arrays.toString(validationException.getErrors().toArray()));
      return ServerResponse.status(validationException.getStatusCode())
          .header("Reason", validationException.getReason())
          .contentType(MediaType.APPLICATION_JSON)
          .body(BodyInserters.fromValue(validationException.getErrors()));
    }

    if (exception instanceof DataMatchException matchException) {
      log.error("Found matches: {}", matchException.getMatches());
      return ServerResponse
          .status(matchException.getStatusCode())
          .contentType(MediaType.APPLICATION_JSON)
          .body(BodyInserters.fromValue(matchException.getMatches()));
    }

    if (exception instanceof IllegalStateException e) {

      if (e.getCause() instanceof SubmissionNotCompletedException notCompletedException) {
        log.error("Submission is still ongoing: {}", notCompletedException.getReason());
        return ServerResponse.status(notCompletedException.getStatusCode())
            .contentType(MediaType.APPLICATION_JSON)
            .header("x-sub-id", notCompletedException.getSubmissionId().toString())
            .header("Location",
                "/api/clients/submissions/" + notCompletedException.getSubmissionId())
            .body(
                BodyInserters.fromValue(Objects.requireNonNull(notCompletedException.getReason())));
      }
      log.error("Request encountered an illegal state", exception);
      return ServerResponse.status(HttpStatus.REQUEST_TIMEOUT)
          .contentType(MediaType.APPLICATION_JSON)
          .body(BodyInserters.fromValue(GENERIC_TIMEOUT_MESSAGE));
    }

    // Set the default error status to INTERNAL_SERVER_ERROR
    HttpStatusCode errorStatus = HttpStatus.INTERNAL_SERVER_ERROR;
    // Public message; developer-authored ResponseStatusException reasons are kept below
    String errorMessage = GENERIC_ERROR_MESSAGE;

    // If the error is a ResponseStatusException, keep the reason and status code. Reasons are
    // authored by the application for the client, so they are considered public.
    if (exception instanceof ResponseStatusException responseStatusException) {
      errorMessage = responseStatusException.getReason();
      errorStatus = responseStatusException.getStatusCode();
    }

    // Upstream response bodies are never echoed back to the client; they are logged only.
    if (exception instanceof WebClientResponseException wcre) {
      log.error("Upstream call failed with status {}: {}", wcre.getStatusCode(),
          wcre.getResponseBodyAsString());
      errorMessage = GENERIC_UPSTREAM_MESSAGE;
      errorStatus = wcre.getStatusCode();
    }

    // WebClientRequestException wraps I/O-level failures (connection refused, timeouts, etc.)
    // when talking to a downstream WebClient-backed API. Unlike WebClientResponseException,
    // it has no HTTP status of its own, but it should still be surfaced as a Bad Gateway
    // rather than falling through as an unqualified Internal Server Error.
    if (exception instanceof WebClientRequestException wcre) {
      log.error("Upstream request failed: {} uri={}", wcre.getMessage(), wcre.getUri());
      // The cause chain identifies where the failure happened: UnknownHostException (DNS),
      // ConnectTimeoutException/AnnotatedConnectException (TCP, message carries the resolved
      // address), SSLException (TLS handshake), or ReadTimeoutException (server response stall).
      for (
          Throwable cause = wcre.getCause();
          cause != null;
          cause = cause.getCause()
      ) {
        log.error(
            "Upstream failure cause {} - {}",
            cause.getClass().getName(),
            cause.getMessage()
        );
      }
      errorMessage = GENERIC_UPSTREAM_MESSAGE;
      errorStatus = HttpStatus.BAD_GATEWAY;
    }

    // If the error message is blank, use the generic message
    if (StringUtils.isBlank(errorMessage)) {
      errorMessage = GENERIC_ERROR_MESSAGE;
    }

    // Log the error status and details server-side only
    log.error("{} - {}", errorStatus, exception.getClass().getName(), exception);

    // Return a response with the status code and a fixed public message
    return ServerResponse.status(errorStatus)
        .contentType(MediaType.APPLICATION_JSON)
        .body(BodyInserters.fromValue(errorMessage));
  }

  /**
   * This method is used to handle CSRF (Cross-Site Request Forgery) tokens in the application. It
   * is annotated with @ModelAttribute, which means its executed before any request mapping methods.
   * The method returns a Mono<Void> as the cookie will be set asynchronously behind the scene and
   * this is here only to subscribe the requester to receive the cookie.
   * <p>
   * Another important thing here is that this method will always set the csrf token on the stream.
   *
   * @param exchange The ServerWebExchange interface provides access to information about the
   *                 request and response.
   * @return Mono<Void> If the CSRF token is not present in the ServerWebExchange, it returns an
   * empty Mono. If the CSRF token is present, it adds the token to the ServerWebExchange attributes
   * and then returns a Mono<Void> indicating completion.
   */
  @ModelAttribute
  Mono<Void> csrfCookie(ServerWebExchange exchange) {
    // Retrieve the CSRF token from the ServerWebExchange
    Mono<CsrfToken> csrfToken = exchange.getAttribute(CsrfToken.class.getName());

    // If the CSRF token is not present, return an empty Mono
    if (csrfToken == null) {
      return Mono.empty();
    }

    // If the CSRF token is present, add it to the ServerWebExchange attributes
    // The token is added under the key CsrfRequestDataValueProcessor.DEFAULT_CSRF_ATTR_NAME
    // After adding the token, a Mono<Void> indicating completion is returned
    return csrfToken
        .doOnSuccess(token -> exchange
            .getAttributes()
            .put(CsrfRequestDataValueProcessor.DEFAULT_CSRF_ATTR_NAME, token))
        .then();
  }
  
}
