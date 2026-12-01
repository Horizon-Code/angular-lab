package dev.horizoncode.financebff.domain.money;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Objects;

/**
 * An exact decimal amount in a currency. Never {@code double}: money is {@link BigDecimal}, and
 * amounts in different currencies are only compared after converting both to the same one.
 */
public record Money(BigDecimal amount, Currency currency) {

  public Money {
    Objects.requireNonNull(amount, "amount");
    Objects.requireNonNull(currency, "currency");
  }

  public static Money of(String amount, Currency currency) {
    return new Money(new BigDecimal(amount), currency);
  }

  public static Money of(BigDecimal amount, Currency currency) {
    return new Money(amount, currency);
  }

  /** Rounds to 2 decimals, half away from zero, as shown to clients. */
  public Money round2() {
    return new Money(amount.setScale(2, RoundingMode.HALF_UP), currency);
  }

  /** Same value expressed in the major currency (2,500 GBp → 25 GBP). Exact. */
  public Money toMajor() {
    if (!currency.isMinor()) {
      return this;
    }
    return new Money(
        amount.divide(BigDecimal.valueOf(currency.minorFactor())), currency.major());
  }

  public Money plus(Money other) {
    requireSameCurrency(other);
    return new Money(amount.add(other.amount), currency);
  }

  public Money minus(Money other) {
    requireSameCurrency(other);
    return new Money(amount.subtract(other.amount), currency);
  }

  public Money times(BigDecimal factor) {
    return new Money(amount.multiply(factor), currency);
  }

  public boolean isNegative() {
    return amount.signum() < 0;
  }

  /** Numeric equality, ignoring scale (2.5 equals 2.50). */
  public boolean sameValueAs(Money other) {
    return currency == other.currency && amount.compareTo(other.amount) == 0;
  }

  private void requireSameCurrency(Money other) {
    if (currency != other.currency) {
      throw new IllegalArgumentException(
          "Cannot combine " + currency.code() + " with " + other.currency.code() + "; convert first");
    }
  }
}
