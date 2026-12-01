package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;

/**
 * Port to the core bank: the system that really executes orders. In this lab it does not exist; a
 * simulated, deterministic adapter stands in for it. The BFF never pretends to be it.
 */
public interface CoreBankingGateway {

  /** The bank's own checks before an order can be placed (market open, documents…). */
  Assessment assess(OrderRequest order);

  /** Sends the order. {@code idempotencyKey} makes a retried call place nothing new. */
  Placement place(String idempotencyKey, OrderRequest order);

  record OrderRequest(
      String clientId, String symbol, OrderSide side, OrderType type, BigDecimal quantity, BigDecimal price) {}

  sealed interface Assessment permits Acceptable, Refused {}

  record Acceptable(boolean consentRequired) implements Assessment {}

  record Refused(RejectionReason reason) implements Assessment {}

  sealed interface Placement permits Placed, NotPlaced {}

  record Placed(PlaceOrder.Status status) implements Placement {}

  record NotPlaced(RejectionReason reason) implements Placement {}
}
