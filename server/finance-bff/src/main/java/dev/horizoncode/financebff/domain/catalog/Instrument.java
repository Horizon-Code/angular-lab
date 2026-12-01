package dev.horizoncode.financebff.domain.catalog;

import dev.horizoncode.financebff.domain.money.Currency;
import java.math.BigDecimal;
import java.util.Objects;

/**
 * A tradable instrument as the client sees it. {@code held} is the quantity the client can sell
 * (held minus quantity already in open sell orders).
 */
public record Instrument(
    String symbol, String name, BigDecimal price, Currency currency, BigDecimal tickSize, BigDecimal held) {

  public Instrument {
    Objects.requireNonNull(symbol, "symbol");
    Objects.requireNonNull(name, "name");
    Objects.requireNonNull(price, "price");
    Objects.requireNonNull(currency, "currency");
    Objects.requireNonNull(tickSize, "tickSize");
    Objects.requireNonNull(held, "held");
  }
}
