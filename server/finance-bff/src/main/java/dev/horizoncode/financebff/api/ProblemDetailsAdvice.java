package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.InvalidOrderException;
import dev.horizoncode.financebff.application.NoCashAccountException;
import dev.horizoncode.financebff.application.PreviewNotFoundException;
import dev.horizoncode.financebff.application.UnknownCashAccountException;
import dev.horizoncode.financebff.application.UnknownInstrumentException;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Every error leaves the service as RFC 9457 Problem Details ({@code application/problem+json}).
 * Spring MVC's own exceptions (400, 404, 405, 415…) are handled by the base class; anything
 * unexpected becomes a 500 that never leaks a stack trace or an exception message.
 */
@RestControllerAdvice
class ProblemDetailsAdvice extends ResponseEntityExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(ProblemDetailsAdvice.class);

  @ExceptionHandler({UnknownInstrumentException.class, UnknownCashAccountException.class})
  ProblemDetail unknownReference(RuntimeException ex) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, ex.getMessage());
    problem.setTitle("Bad Request");
    return problem;
  }

  @ExceptionHandler(InvalidOrderException.class)
  ProblemDetail invalidOrder(InvalidOrderException ex) {
    ProblemDetail problem =
        ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "The order draft is not valid.");
    problem.setTitle("Bad Request");
    problem.setProperty("issues", ex.issues().stream().map(OrderIssue::code).toList());
    return problem;
  }

  @ExceptionHandler(NoCashAccountException.class)
  ProblemDetail noCashAccount(NoCashAccountException ex) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
    problem.setTitle("Not Found");
    return problem;
  }

  @ExceptionHandler(PreviewNotFoundException.class)
  ProblemDetail previewNotFound(PreviewNotFoundException ex) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
    problem.setTitle("Not Found");
    return problem;
  }

  @ExceptionHandler(Exception.class)
  ProblemDetail unexpected(Exception ex) {
    log.error("Unexpected error", ex);
    ProblemDetail problem = ProblemDetail.forStatus(HttpStatus.INTERNAL_SERVER_ERROR);
    problem.setTitle("Internal Server Error");
    problem.setDetail("Something went wrong on our side. Try again in a moment.");
    return problem;
  }
}
