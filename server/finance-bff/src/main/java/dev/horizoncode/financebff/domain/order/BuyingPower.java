package dev.horizoncode.financebff.domain.order;

import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;

/**
 * Compares an order's cost with the cash available, in the cash account's currency. In the
 * frontend this is only a warning; on the server it decides ({@code insufficient-funds}).
 */
public final class BuyingPower {

  private BuyingPower() {}

  public sealed interface Check permits Enough, Insufficient {}

  public record Enough(Money remaining) implements Check {}

  public record Insufficient(Money shortfall) implements Check {}

  public static Check check(Money estimatedCost, Money available, RateTable rates) {
    Money cost = rates.convert(estimatedCost, available.currency());
    Money difference = available.minus(cost);
    if (difference.isNegative()) {
      return new Insufficient(Money.of(difference.amount().negate(), available.currency()).round2());
    }
    return new Enough(difference.round2());
  }
}
