package dev.horizoncode.financebff.infrastructure.faults;

import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.util.Arrays;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;

/**
 * Named behaviours that tests and the demo can provoke with the {@code X-Lab-Scenario} header.
 * They exist only when the {@code faults} profile is active; otherwise nothing reads the header.
 */
public enum FaultScenario {
  ACCEPTED("accepted", null),
  REQUIRES_CONSENT("requires-consent", null),
  REJECTED_INSUFFICIENT_FUNDS("rejected:insufficient-funds", RejectionReason.INSUFFICIENT_FUNDS),
  REJECTED_MARKET_CLOSED("rejected:market-closed", RejectionReason.MARKET_CLOSED),
  REJECTED_INVALID_PRICE("rejected:invalid-price", RejectionReason.INVALID_PRICE),
  REJECTED_POSITION_EXCEEDED("rejected:position-exceeded", RejectionReason.POSITION_EXCEEDED),
  SERVER_ERROR("server-error", null),
  SLOW("slow", null),
  EMPTY("empty", null),
  // Slice 2 (spec banking-review-server-preview, "New server scenarios").
  CONFIRM_REJECTED_INSUFFICIENT_FUNDS("confirm-rejected:insufficient-funds", null, RejectionReason.INSUFFICIENT_FUNDS),
  CONFIRM_REJECTED_MARKET_CLOSED("confirm-rejected:market-closed", null, RejectionReason.MARKET_CLOSED),
  CONFIRM_REJECTED_INVALID_PRICE("confirm-rejected:invalid-price", null, RejectionReason.INVALID_PRICE),
  CONFIRM_REJECTED_POSITION_EXCEEDED("confirm-rejected:position-exceeded", null, RejectionReason.POSITION_EXCEEDED),
  CONFIRM_REJECTED_PRICE_CHANGED("confirm-rejected:price-changed", null, RejectionReason.PRICE_CHANGED),
  PREVIEW_EXPIRED("preview-expired", null),
  PREVIEW_NOT_FOUND("preview-not-found", null),
  PLACE_SERVER_ERROR("place-server-error", null),
  PLACE_ERROR_AFTER_PLACING("place-error-after-placing", null),
  PLACE_NO_RESPONSE("place-no-response", null),
  PENDING_CHECK_ERROR("pending-check-error", null),
  PREVIEW_LOAD_ERROR("preview-load-error", null),
  DISCARD_ERROR("discard-error", null),
  // Order list (spec banking-orders, "Server work needed").
  ORDERS_EMPTY("orders-empty", null),
  PLACE_HELD("place-held", null),
  AMENDMENT_INVALID("amendment-invalid", null),
  CHANGE_NO_RESPONSE("change-no-response", null),
  CANCEL_ERROR_AFTER_CANCELLING("cancel-error-after-cancelling", null);

  public static final String HEADER = "X-Lab-Scenario";
  static final String ATTRIBUTE = FaultScenario.class.getName();

  private final String code;
  private final RejectionReason rejection;
  private final RejectionReason confirmRejection;

  FaultScenario(String code, RejectionReason rejection) {
    this(code, rejection, null);
  }

  FaultScenario(String code, RejectionReason rejection, RejectionReason confirmRejection) {
    this.code = code;
    this.rejection = rejection;
    this.confirmRejection = confirmRejection;
  }

  /** The rejection this scenario forces when the order is confirmed (the preview succeeds), or null. */
  public RejectionReason confirmRejection() {
    return confirmRejection;
  }

  public String code() {
    return code;
  }

  /** The business rejection this scenario forces on the preview, or null. */
  public RejectionReason rejection() {
    return rejection;
  }

  /** Unknown or missing names fall back to {@link #ACCEPTED}: a typo never breaks the demo. */
  public static FaultScenario parse(String raw) {
    return Arrays.stream(values()).filter(s -> s.code.equals(raw)).findFirst().orElse(ACCEPTED);
  }

  /** The scenario of the current request (set by {@link FaultInjectionFilter}). */
  static FaultScenario current() {
    RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
    Object value = attributes == null ? null : attributes.getAttribute(ATTRIBUTE, RequestAttributes.SCOPE_REQUEST);
    return value instanceof FaultScenario scenario ? scenario : ACCEPTED;
  }
}
