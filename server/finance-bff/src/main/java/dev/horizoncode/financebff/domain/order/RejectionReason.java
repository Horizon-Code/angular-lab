package dev.horizoncode.financebff.domain.order;

/** Business rejections the bank can answer with. Not errors: an outcome with a reason. */
public enum RejectionReason {
  INSUFFICIENT_FUNDS("insufficient-funds"),
  MARKET_CLOSED("market-closed"),
  INVALID_PRICE("invalid-price"),
  POSITION_EXCEEDED("position-exceeded"),
  /** Confirm time only: the re-priced total moved against the client beyond the tolerance. */
  PRICE_CHANGED("price-changed");

  private final String code;

  RejectionReason(String code) {
    this.code = code;
  }

  public String code() {
    return code;
  }
}
