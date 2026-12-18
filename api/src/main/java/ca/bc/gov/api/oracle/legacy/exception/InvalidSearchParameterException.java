package ca.bc.gov.api.oracle.legacy.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.server.ResponseStatusException;

/** Raised when a search request contains an invalid parameter value. */
@ResponseStatus(value = HttpStatus.BAD_REQUEST)
public class InvalidSearchParameterException extends ResponseStatusException {

  /**
   * Creates the exception with the provided validation message.
   *
   * @param reason the validation message
   */
  public InvalidSearchParameterException(String reason) {
    super(HttpStatus.BAD_REQUEST, reason);
  }
}
