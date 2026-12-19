package dev.horizoncode.financebff.application;

/** Executed or cancelled: nothing left to modify or cancel (409 with the current order). */
public class OrderNotChangeableException extends RuntimeException {

  private final transient OrderBookPort.StoredOrder current;

  public OrderNotChangeableException(OrderBookPort.StoredOrder current) {
    super("The order can no longer be changed");
    this.current = current;
  }

  public OrderBookPort.StoredOrder current() {
    return current;
  }
}
