package dev.horizoncode.financebff.domain.money;

import java.math.BigDecimal;
import java.math.MathContext;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** Exchange rates between major currencies: 1 unit of {@code from} = rate units of {@code to}. */
public final class RateTable {

  private final Map<String, BigDecimal> rates;

  private RateTable(Map<String, BigDecimal> rates) {
    this.rates = Collections.unmodifiableMap(new LinkedHashMap<>(rates));
  }

  /** Keys are written {@code "USD->EUR"}, as on the wire. */
  public static RateTable of(Map<String, BigDecimal> rates) {
    rates.keySet().forEach(RateTable::requireValidPair);
    return new RateTable(rates);
  }

  public static RateTable empty() {
    return new RateTable(Map.of());
  }

  public Map<String, BigDecimal> asMap() {
    return rates;
  }

  /**
   * Converts {@code value} into the major currency {@code target}, normalising minor units first.
   * Uses the direct rate, or the inverse of the opposite pair. Not rounded: round only for display.
   */
  public Money convert(Money value, Currency target) {
    if (target.isMinor()) {
      throw new IllegalArgumentException("Convert into a major currency, not " + target.code());
    }
    Money major = value.toMajor();
    if (major.currency() == target) {
      return major;
    }
    BigDecimal direct = rates.get(key(major.currency(), target));
    if (direct != null) {
      return Money.of(major.amount().multiply(direct), target);
    }
    BigDecimal inverse = rates.get(key(target, major.currency()));
    if (inverse != null && inverse.signum() != 0) {
      return Money.of(major.amount().divide(inverse, MathContext.DECIMAL128), target);
    }
    throw new CurrencyConversionException(value.currency(), target);
  }

  private static String key(Currency from, Currency to) {
    return from.code() + "->" + to.code();
  }

  private static void requireValidPair(String key) {
    String[] parts = key.split("->");
    boolean valid =
        parts.length == 2
            && Currency.fromCode(parts[0]).filter(c -> !c.isMinor()).isPresent()
            && Currency.fromCode(parts[1]).filter(c -> !c.isMinor()).isPresent();
    if (!valid) {
      throw new IllegalArgumentException("Invalid rate pair: " + key);
    }
  }
}
