package dev.horizoncode.financebff.domain.order;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * An order as the client wrote it. {@code price} is required for limit and stop orders, in the
 * instrument's quote currency; {@code availablePosition} only matters for sell orders.
 */
public record OrderDraft(
    OrderSide side,
    OrderType type,
    BigDecimal quantity,
    BigDecimal price,
    BigDecimal tickSize,
    BigDecimal availablePosition) {

  public OrderDraft {
    Objects.requireNonNull(side, "side");
    Objects.requireNonNull(type, "type");
    Objects.requireNonNull(quantity, "quantity");
    Objects.requireNonNull(tickSize, "tickSize");
    if (tickSize.signum() <= 0) {
      throw new IllegalArgumentException("tickSize must be positive");
    }
  }
}
