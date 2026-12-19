package dev.horizoncode.financebff.infrastructure.corebank;

import dev.horizoncode.financebff.application.CoreBankingGateway;
import dev.horizoncode.financebff.domain.order.OrderSide;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;

/**
 * How the simulated core bank executes orders. Deterministic, so tests and demos can count on it:
 *
 * <ul>
 *   <li><b>Market</b>: fully executed {@link #FIRST} after placement.
 *   <li><b>Limit / stop</b>, while the price condition holds (limit buy: price ≤ limit; limit sell:
 *       price ≥ limit; stop buy: price ≥ stop; stop sell: price ≤ stop): half the quantity (rounded
 *       down, at least 1) {@link #FIRST} after placement, the rest {@link #REST} after placement. An
 *       order of 1 executes whole at the first step.
 *   <li>While the condition does not hold, nothing executes: the order stays open.
 * </ul>
 *
 * Executions happen at the instrument's current price. A real bank does none of this on a timer;
 * the point is to have open, partly executed and executed orders to show, modify and cancel.
 */
final class ExecutionSchedule {

  static final Duration FIRST = Duration.ofSeconds(5);
  static final Duration REST = Duration.ofSeconds(65);

  private ExecutionSchedule() {}

  static BigDecimal executedBy(CoreBankingGateway.Execution order, BigDecimal marketPrice, Instant now) {
    Duration elapsed = Duration.between(order.placedAt(), now);
    if (elapsed.compareTo(FIRST) < 0) {
      return BigDecimal.ZERO;
    }
    return switch (order.type()) {
      case MARKET -> order.quantity();
      case LIMIT, STOP -> {
        if (!conditionHolds(order, marketPrice)) {
          yield BigDecimal.ZERO;
        }
        if (elapsed.compareTo(REST) >= 0) {
          yield order.quantity();
        }
        BigDecimal half = order.quantity().divide(BigDecimal.TWO, 0, RoundingMode.DOWN);
        yield half.max(BigDecimal.ONE).min(order.quantity());
      }
    };
  }

  static boolean conditionHolds(CoreBankingGateway.Execution order, BigDecimal marketPrice) {
    if (order.price() == null) {
      return true;
    }
    int cmp = marketPrice.compareTo(order.price());
    boolean buy = order.side() == OrderSide.BUY;
    return switch (order.type()) {
      case LIMIT -> buy ? cmp <= 0 : cmp >= 0;
      case STOP -> buy ? cmp >= 0 : cmp <= 0;
      case MARKET -> true;
    };
  }
}
