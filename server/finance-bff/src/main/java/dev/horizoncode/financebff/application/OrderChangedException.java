package dev.horizoncode.financebff.application;

/** The order changed since the client last read it (version mismatch): 409 with the current order. */
public class OrderChangedException extends RuntimeException {

  private final transient OrderBookPort.StoredOrder current;

  public OrderChangedException(OrderBookPort.StoredOrder current) {
    super("The order changed since it was read");
    this.current = current;
  }

  public OrderBookPort.StoredOrder current() {
    return current;
  }
}
