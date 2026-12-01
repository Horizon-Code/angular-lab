package dev.horizoncode.financebff.domain.order;

import dev.horizoncode.financebff.domain.money.Money;
import java.math.BigDecimal;

/** Fee schedule: 0.1 % of the order value, minimum 1.50, in the currency of the value. */
public final class Fees {

  public static final BigDecimal RATE = new BigDecimal("0.001");
  public static final BigDecimal MINIMUM = new BigDecimal("1.50");

  private Fees() {}

  public static Money orderFee(Money value) {
    BigDecimal proportional = value.amount().multiply(RATE);
    return Money.of(proportional.max(MINIMUM), value.currency()).round2();
  }
}
