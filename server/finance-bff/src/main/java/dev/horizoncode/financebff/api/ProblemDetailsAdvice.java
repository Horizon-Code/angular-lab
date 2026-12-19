package dev.horizoncode.financebff.api;

import dev.horizoncode.financebff.application.ConsentRequiredException;
import dev.horizoncode.financebff.application.InvalidAmendmentException;
import dev.horizoncode.financebff.application.InvalidOrderException;
import dev.horizoncode.financebff.application.OrderChangedException;
import dev.horizoncode.financebff.application.OrderNotChangeableException;
import dev.horizoncode.financebff.application.OrderNotFoundException;
import dev.horizoncode.financebff.application.NoCashAccountException;
import dev.horizoncode.financebff.application.NoClientProfileException;
import dev.horizoncode.financebff.application.PreviewAlreadyUsedException;
import dev.horizoncode.financebff.application.PreviewExpiredException;
import dev.horizoncode.financebff.application.PreviewNotFoundException;
import dev.horizoncode.financebff.application.PreviewStorePort;
import dev.horizoncode.financebff.application.UnknownCashAccountException;
import dev.horizoncode.financebff.application.UnknownInstrumentException;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import jakarta.validation.ConstraintViolationException;
import java.net.URI;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/**
 * Every error leaves the service as RFC 9457 Problem Details ({@code application/problem+json}),
 * with a {@code type} from the contract. Anything unexpected becomes a 500 that never leaks a stack
 * trace or an exception message.
 */
@RestControllerAdvice
class ProblemDetailsAdvice extends ResponseEntityExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(ProblemDetailsAdvice.class);

  static final URI INVALID_DRAFT = URI.create("/problems/invalid-draft");
  static final URI MALFORMED = URI.create("/problems/malformed-request");
  static final URI NOT_FOUND = URI.create("/problems/preview-not-found");
  static final URI ALREADY_USED = URI.create("/problems/preview-already-used");
  static final URI EXPIRED = URI.create("/problems/preview-expired");
  static final URI SERVER_ERROR = URI.create("/problems/server-error");
  static final URI NO_CLIENT_PROFILE = URI.create("/problems/no-client-profile");
  static final URI ORDER_NOT_FOUND = URI.create("/problems/order-not-found");
  static final URI ORDER_CHANGED = URI.create("/problems/order-changed");
  static final URI ORDER_NOT_CHANGEABLE = URI.create("/problems/order-not-changeable");
  static final URI INVALID_AMENDMENT = URI.create("/problems/invalid-amendment");
  static final URI AMENDMENT_REJECTED = URI.create("/problems/amendment-rejected");

  private static ProblemDetail problem(HttpStatus status, URI type, String title, String detail) {
    ProblemDetail p = ProblemDetail.forStatusAndDetail(status, detail);
    p.setType(type);
    p.setTitle(title);
    return p;
  }

  @ExceptionHandler({UnknownInstrumentException.class, UnknownCashAccountException.class})
  ProblemDetail unknownReference(RuntimeException ex) {
    return problem(HttpStatus.BAD_REQUEST, MALFORMED, "Bad Request", ex.getMessage());
  }

  @ExceptionHandler(InvalidOrderException.class)
  ProblemDetail invalidOrder(InvalidOrderException ex) {
    ProblemDetail p = problem(HttpStatus.BAD_REQUEST, INVALID_DRAFT, "Bad Request", "The order draft is not valid.");
    p.setProperty("issues", ex.issues().stream().map(OrderIssue::code).toList());
    return p;
  }

  @ExceptionHandler(ConsentRequiredException.class)
  ProblemDetail consentRequired(ConsentRequiredException ex) {
    ProblemDetail p = problem(HttpStatus.BAD_REQUEST, INVALID_DRAFT, "Bad Request", ex.getMessage());
    p.setProperty("issues", List.of(OrderIssue.CONSENT_REQUIRED.code()));
    return p;
  }

  @ExceptionHandler(ConstraintViolationException.class)
  ProblemDetail malformedId(ConstraintViolationException ex) {
    return problem(HttpStatus.BAD_REQUEST, MALFORMED, "Bad Request", "The request is malformed.");
  }

  @ExceptionHandler(OrderNotFoundException.class)
  ProblemDetail orderNotFound(OrderNotFoundException ex) {
    return problem(HttpStatus.NOT_FOUND, ORDER_NOT_FOUND, "Not Found", "This order doesn't exist.");
  }

  @ExceptionHandler(OrderChangedException.class)
  ProblemDetail orderChanged(OrderChangedException ex) {
    ProblemDetail p = problem(HttpStatus.CONFLICT, ORDER_CHANGED, "Conflict", "This order changed since you last saw it.");
    p.setProperty("order", OrderDto.from(ex.current()));
    return p;
  }

  @ExceptionHandler(OrderNotChangeableException.class)
  ProblemDetail orderNotChangeable(OrderNotChangeableException ex) {
    ProblemDetail p = problem(HttpStatus.CONFLICT, ORDER_NOT_CHANGEABLE, "Conflict", "This order is executed or cancelled: it can no longer change.");
    p.setProperty("order", OrderDto.from(ex.current()));
    return p;
  }

  @ExceptionHandler(InvalidAmendmentException.class)
  ProblemDetail invalidAmendment(InvalidAmendmentException ex) {
    ProblemDetail p = problem(HttpStatus.BAD_REQUEST, INVALID_AMENDMENT, "Bad Request", ex.getMessage());
    if (!ex.issues().isEmpty()) {
      p.setProperty("issues", ex.issues().stream().map(OrderIssue::code).toList());
    }
    return p;
  }

  @ExceptionHandler(OrdersController.ModificationRejected.class)
  ProblemDetail amendmentRejected(OrdersController.ModificationRejected ex) {
    ProblemDetail p =
        problem(HttpStatus.valueOf(422), AMENDMENT_REJECTED, "Unprocessable Content", "The bank did not accept this change. The order is unchanged.");
    p.setProperty("reason", FinanceController.reason(ex.rejected().reason()));
    p.setProperty("order", OrderDto.from(ex.rejected().order()));
    return p;
  }

  @ExceptionHandler(NoClientProfileException.class)
  ProblemDetail noClientProfile(NoClientProfileException ex) {
    return problem(HttpStatus.FORBIDDEN, NO_CLIENT_PROFILE, "Forbidden", ex.getMessage());
  }

  @ExceptionHandler(NoCashAccountException.class)
  ProblemDetail noCashAccount(NoCashAccountException ex) {
    return problem(HttpStatus.NOT_FOUND, URI.create("about:blank"), "Not Found", ex.getMessage());
  }

  @ExceptionHandler(PreviewNotFoundException.class)
  ProblemDetail previewNotFound(PreviewNotFoundException ex) {
    return problem(HttpStatus.NOT_FOUND, NOT_FOUND, "Not Found", "This order preview doesn't exist.");
  }

  @ExceptionHandler(PreviewAlreadyUsedException.class)
  ProblemDetail alreadyUsed(PreviewAlreadyUsedException ex) {
    PreviewStorePort.StoredPreview p = ex.preview();
    ProblemDetail problem = problem(HttpStatus.CONFLICT, ALREADY_USED, "Conflict", "This order preview has already been confirmed.");
    problem.setProperty("draft", Drafts.toWire(p.command()));
    if (p.orderId() != null) {
      problem.setProperty("orderId", p.orderId());
      if (p.orderStatus() != null) {
        problem.setProperty("orderStatus", p.orderStatus().name().toLowerCase(Locale.ROOT));
      }
    }
    if (p.rejectionReason() != null) {
      problem.setProperty("reason", p.rejectionReason().code());
    }
    return problem;
  }

  @ExceptionHandler(PreviewExpiredException.class)
  ProblemDetail expired(PreviewExpiredException ex) {
    ProblemDetail problem = problem(HttpStatus.GONE, EXPIRED, "Gone", "This order preview has expired.");
    problem.setProperty("draft", Drafts.toWire(ex.preview().command()));
    return problem;
  }

  /** Spring MVC's own 4xx (malformed JSON, validation, wrong method…) get the contract's types. */
  @Override
  protected ResponseEntity<Object> handleExceptionInternal(
      Exception ex, Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
    if (body instanceof ProblemDetail p && status.value() == 400) {
      p.setType(MALFORMED);
    }
    return super.handleExceptionInternal(ex, body, headers, status, request);
  }

  @Override
  protected ResponseEntity<Object> handleHandlerMethodValidationException(
      HandlerMethodValidationException ex, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
    return ResponseEntity.badRequest().body(problem(HttpStatus.BAD_REQUEST, MALFORMED, "Bad Request", "The request is malformed."));
  }

  @ExceptionHandler(Exception.class)
  ProblemDetail unexpected(Exception ex) {
    log.error("Unexpected error", ex);
    return problem(
        HttpStatus.INTERNAL_SERVER_ERROR, SERVER_ERROR, "Internal Server Error", "Something went wrong on our side. Try again in a moment.");
  }
}
