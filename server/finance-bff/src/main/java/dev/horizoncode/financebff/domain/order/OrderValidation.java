package dev.horizoncode.financebff.domain.order;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/**
 * The draft rules both sides apply (see {@code contracts/finance/reference-cases.json}). On the
 * server they are not advice: a draft with issues is never priced or placed.
 */
public final class OrderValidation {

  private OrderValidation() {}

  public static List<OrderIssue> validate(OrderDraft draft) {
    List<OrderIssue> issues = new ArrayList<>();

    if (draft.quantity().signum() <= 0) {
      issues.add(OrderIssue.QUANTITY_NOT_POSITIVE);
    } else if (!isWhole(draft.quantity())) {
      issues.add(OrderIssue.QUANTITY_NOT_WHOLE);
    }

    if (draft.type().needsPrice()) {
      if (draft.price() == null) {
        issues.add(OrderIssue.PRICE_REQUIRED);
      } else if (draft.price().signum() <= 0) {
        issues.add(OrderIssue.PRICE_NOT_POSITIVE);
      } else if (!isOnTick(draft.price(), draft.tickSize())) {
        issues.add(OrderIssue.PRICE_OFF_TICK);
      }
    }

    if (draft.side() == OrderSide.SELL
        && draft.availablePosition() != null
        && draft.quantity().compareTo(draft.availablePosition()) > 0) {
      issues.add(OrderIssue.POSITION_EXCEEDED);
    }

    return List.copyOf(issues);
  }

  private static boolean isWhole(BigDecimal value) {
    return value.stripTrailingZeros().scale() <= 0;
  }

  /** Exact with decimals: 12.55 is on a 0.05 grid, 12.52 is not. */
  private static boolean isOnTick(BigDecimal price, BigDecimal tickSize) {
    return price.remainder(tickSize).signum() == 0;
  }
}
