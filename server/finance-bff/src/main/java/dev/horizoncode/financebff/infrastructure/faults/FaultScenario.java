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
  EMPTY("empty", null);

  public static final String HEADER = "X-Lab-Scenario";
  static final String ATTRIBUTE = FaultScenario.class.getName();

  private final String code;
  private final RejectionReason rejection;

  FaultScenario(String code, RejectionReason rejection) {
    this.code = code;
    this.rejection = rejection;
  }

  public String code() {
    return code;
  }

  /** The business rejection this scenario forces, or null. */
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
