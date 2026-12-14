package ca.bc.gov.app.service.bcregistry;

import static org.assertj.core.api.Assertions.assertThat;

import ca.bc.gov.app.exception.NoClientDataFound;
import java.io.IOException;
import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.web.reactive.function.client.WebClientRequestException;
import org.springframework.web.server.ResponseStatusException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

@DisplayName("Unit Test | BC Registry connection retry")
class BcRegistryServiceRetryTest {

  private static final URI REGISTRY_URI =
      URI.create("http://127.0.0.1:1/registry-search/api/v2/search/businesses");

  private static WebClientRequestException requestFailure(Throwable cause) {
    return new WebClientRequestException(cause, HttpMethod.POST, REGISTRY_URI, new HttpHeaders());
  }

  @Test
  @DisplayName("replays a connect-level failure exactly once")
  void shouldReplayOnceOnConnectFailure() {
    AtomicInteger attempts = new AtomicInteger();

    Flux<String> call =
        BcRegistryService.retryOnceOnConnectFailure(
            Flux.<String>defer(
                () -> {
                  if (attempts.incrementAndGet() == 1) {
                    return Mono.error(requestFailure(new ConnectException("connection timed out")));
                  }
                  return Mono.just("Y");
                }));

    StepVerifier.create(call).expectNext("Y").verifyComplete();

    assertThat(attempts.get()).isEqualTo(2);
  }

  @Test
  @DisplayName("does not replay twice")
  void shouldNotReplayMoreThanOnce() {
    AtomicInteger attempts = new AtomicInteger();

    Flux<String> call =
        BcRegistryService.retryOnceOnConnectFailure(
            Flux.<String>defer(
                () -> {
                  attempts.incrementAndGet();
                  return Mono.error(requestFailure(new ConnectException("connection refused")));
                }));

    StepVerifier.create(call).expectError(WebClientRequestException.class).verify();

    assertThat(attempts.get()).isEqualTo(2);
  }

  @Test
  @DisplayName("propagates the original error instead of a retry-exhaustion wrapper")
  void shouldPropagateOriginalError() {
    WebClientRequestException original = requestFailure(new ConnectException("connection refused"));

    StepVerifier.create(BcRegistryService.retryOnceOnConnectFailure(Flux.error(original)))
        .expectErrorSatisfies(
            error ->
                assertThat(error)
                    .isSameAs(original)
                    .extracting(Throwable::getCause)
                    .isInstanceOf(ConnectException.class))
        .verify();
  }

  @Test
  @DisplayName("never replays a read/response timeout")
  void shouldNotReplayReadTimeout() {
    AtomicInteger attempts = new AtomicInteger();

    Flux<String> call =
        BcRegistryService.retryOnceOnConnectFailure(
            Flux.<String>defer(
                () -> {
                  attempts.incrementAndGet();
                  return Mono.error(requestFailure(new SocketTimeoutException("read timed out")));
                }));

    StepVerifier.create(call).expectError(WebClientRequestException.class).verify();

    assertThat(attempts.get()).isEqualTo(1);
  }

  @Test
  @DisplayName("never replays an HTTP error status")
  void shouldNotReplayHttpStatusFailure() {
    AtomicInteger attempts = new AtomicInteger();

    Flux<String> call =
        BcRegistryService.retryOnceOnConnectFailure(
            Flux.<String>defer(
                () -> {
                  attempts.incrementAndGet();
                  return Mono.error(new NoClientDataFound("C0123456"));
                }));

    StepVerifier.create(call).expectError(NoClientDataFound.class).verify();

    assertThat(attempts.get()).isEqualTo(1);
  }

  @Test
  @DisplayName("leaves an empty completion empty")
  void shouldPreserveEmptyCompletion() {
    StepVerifier.create(BcRegistryService.retryOnceOnConnectFailure(Mono.<String>empty()))
        .expectNextCount(0)
        .verifyComplete();
  }

  @Test
  @DisplayName("classifies only pre-delivery failures as connect-level")
  void shouldClassifyConnectLevelFailures() {
    assertThat(
            BcRegistryService.isConnectLevelFailure(
                requestFailure(new ConnectException("connection refused"))))
        .isTrue();

    assertThat(
            BcRegistryService.isConnectLevelFailure(
                requestFailure(new UnknownHostException("api.connect.gov.bc.ca"))))
        .isTrue();
    assertThat(
            BcRegistryService.isConnectLevelFailure(
                requestFailure(new NoRouteToHostException("no route to host"))))
        .isTrue();

    assertThat(
            BcRegistryService.isConnectLevelFailure(
                requestFailure(new SocketTimeoutException("read timed out"))))
        .isFalse();
    assertThat(
            BcRegistryService.isConnectLevelFailure(
                requestFailure(new TimeoutException("did not observe any item"))))
        .isFalse();
    assertThat(
            BcRegistryService.isConnectLevelFailure(requestFailure(new IOException("broken pipe"))))
        .isFalse();
    assertThat(
            BcRegistryService.isConnectLevelFailure(
                new ResponseStatusException(org.springframework.http.HttpStatus.BAD_GATEWAY)))
        .isFalse();
  }

  @Test
  @DisplayName("finds a connect failure nested in a cause chain")
  void shouldDetectNestedConnectCause() {
    Throwable nested =
        new IllegalStateException(
            "wrapper",
            new IllegalArgumentException("middle", new ConnectException("connection refused")));

    assertThat(BcRegistryService.isConnectLevelFailure(nested)).isTrue();
  }

  /** A fault that reports itself as its own cause, which the traversal must not follow forever. */
  private static final class SelfCaused extends RuntimeException {
    SelfCaused() {
      super("self-referencing");
    }

    @Override
    public synchronized Throwable getCause() {
      return this;
    }
  }

  @Test
  @DisplayName("stops on a self-referencing cause chain instead of looping")
  void shouldNotLoopOnSelfReferencingCause() {
    Duration verification =
        StepVerifier.create(
                BcRegistryService.retryOnceOnConnectFailure(Flux.error(new SelfCaused())))
            .expectError(SelfCaused.class)
            .verify();

    assertThat(verification).isLessThan(Duration.ofSeconds(5));
  }
}
