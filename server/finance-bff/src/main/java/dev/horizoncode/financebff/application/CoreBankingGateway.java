package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;
import java.time.Instant;

/**
 * Port to the core bank: the system that really executes orders. In this lab it does not exist; a
 * simulated, deterministic adapter stands in for it. The BFF never pretends to be it.
 */
public interface CoreBankingGateway {

  /** The bank's own checks before an order can be placed (market open, documents…). */
  Assessment assess(OrderRequest order);

  /** Sends the order. {@code idempotencyKey} makes a retried call place nothing new. */
  Placement place(String idempotencyKey, OrderRequest order);

  /**
   * How much of a placed order the bank has executed by {@code now} (cumulative quantity), given the
   * instrument's current price. The lab's simulated bank answers deterministically.
   */
  BigDecimal executedQuantity(Execution order, BigDecimal marketPrice, Instant now);

  /** When the instrument's current trading session closes (no preview outlives it, BR-4). */
  Instant sessionClose(String symbol, Instant now);

  record OrderRequest(
      String clientId, String symbol, OrderSide side, OrderType type, BigDecimal quantity, BigDecimal price) {}

  record Execution(String orderId, OrderType type, OrderSide side, BigDecimal quantity, BigDecimal price, Instant placedAt) {}

  sealed interface Assessment permits Acceptable, Refused {}

  record Acceptable(boolean consentRequired) implements Assessment {}

  record Refused(RejectionReason reason) implements Assessment {}

  sealed interface Placement permits Placed, NotPlaced {}

  record Placed(PlaceOrder.Status status) implements Placement {}

  record NotPlaced(RejectionReason reason) implements Placement {}
}
