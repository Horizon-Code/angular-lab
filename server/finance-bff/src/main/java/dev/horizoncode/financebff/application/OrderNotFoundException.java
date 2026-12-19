package dev.horizoncode.financebff.application;

/** No such order for this client (unknown, or someone else's: the same answer, 404). */
public class OrderNotFoundException extends RuntimeException {

  public OrderNotFoundException(String orderId) {
    super("Order not found: " + orderId);
  }
}
