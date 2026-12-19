package dev.horizoncode.financebff.domain.order;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * What a client may change in an order (domain rule 5). An open order: its quantity and, for a
 * limit or stop order, its price. A partly executed order: only the quantity still to execute; the
 * new total can never be at or below what has already executed. A market order has no price.
 */
public final class OrderAmendment {

  private OrderAmendment() {}

  public enum Problem {
    /** The new total is not more than what already executed: nothing would be left to execute. */
    NOTHING_LEFT,
    /** A partly executed order keeps its price; only the remaining quantity can change. */
    PRICE_LOCKED,
    /** A market order has no price to change. */
    NO_PRICE_AT_MARKET,
    /** The request changes nothing. */
    NO_CHANGE
  }

  public static Problem check(
      OrderStatus status, OrderType type, BigDecimal filled, BigDecimal currentQuantity, BigDecimal currentPrice,
      BigDecimal newQuantity, BigDecimal newPrice) {
    if (!status.canChange()) {
      throw new IllegalStateException("Only an open or partly executed order can be amended");
    }
    if (type == OrderType.MARKET && newPrice != null) {
      return Problem.NO_PRICE_AT_MARKET;
    }
    if (newQuantity.compareTo(filled) <= 0) {
      return Problem.NOTHING_LEFT;
    }
    boolean priceChanges = type != OrderType.MARKET && !samePrice(currentPrice, newPrice);
    if (status == OrderStatus.PARTIALLY_EXECUTED && priceChanges) {
      return Problem.PRICE_LOCKED;
    }
    if (!priceChanges && newQuantity.compareTo(currentQuantity) == 0) {
      return Problem.NO_CHANGE;
    }
    return null;
  }

  private static boolean samePrice(BigDecimal current, BigDecimal requested) {
    if (requested == null) {
      return true; // not sent: keep the current price
    }
    return current != null && current.compareTo(requested) == 0;
  }

  /** The reservation of an open buy shrinks as it executes: the part of the estimate still to execute. */
  public static BigDecimal remainingShare(BigDecimal estimatedTotal, BigDecimal quantity, BigDecimal filled) {
    Objects.requireNonNull(estimatedTotal, "estimatedTotal");
    if (quantity.signum() <= 0) {
      return BigDecimal.ZERO;
    }
    return estimatedTotal.multiply(quantity.subtract(filled)).divide(quantity, 2, java.math.RoundingMode.HALF_UP);
  }
}
