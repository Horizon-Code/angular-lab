package dev.horizoncode.financebff.domain.order;

/** Problems with an order draft that can be decided from the draft alone. */
public enum OrderIssue {
  QUANTITY_NOT_POSITIVE("quantity-not-positive"),
  QUANTITY_NOT_WHOLE("quantity-not-whole"),
  PRICE_REQUIRED("price-required"),
  PRICE_NOT_POSITIVE("price-not-positive"),
  PRICE_OFF_TICK("price-off-tick"),
  POSITION_EXCEEDED("position-exceeded"),
  /** Confirm time only: the preview needs the document accepted and it was not. */
  CONSENT_REQUIRED("consent-required");

  private final String code;

  OrderIssue(String code) {
    this.code = code;
  }

  public String code() {
    return code;
  }
}
