package dev.horizoncode.financebff.domain.order;

import java.util.Locale;

/** Where an order is in its life. Only an open or partly executed order can still change. */
public enum OrderStatus {
  OPEN,
  PARTIALLY_EXECUTED,
  EXECUTED,
  CANCELLED;

  /** Domain rule 5: modify or cancel only while open and not fully executed. */
  public boolean canChange() {
    return this == OPEN || this == PARTIALLY_EXECUTED;
  }

  public String code() {
    return name().toLowerCase(Locale.ROOT).replace('_', '-');
  }
}
