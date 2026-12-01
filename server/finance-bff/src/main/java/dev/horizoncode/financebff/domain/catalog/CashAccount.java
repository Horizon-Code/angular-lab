package dev.horizoncode.financebff.domain.catalog;

import dev.horizoncode.financebff.domain.money.Money;
import java.util.Objects;

/** The client's cash account. Its currency is always a major currency. */
public record CashAccount(String id, String name, Money available) {

  public CashAccount {
    Objects.requireNonNull(id, "id");
    Objects.requireNonNull(name, "name");
    Objects.requireNonNull(available, "available");
    if (available.currency().isMinor()) {
      throw new IllegalArgumentException("A cash account is held in a major currency");
    }
  }
}
