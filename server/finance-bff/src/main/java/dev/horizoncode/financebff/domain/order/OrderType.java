package dev.horizoncode.financebff.domain.order;

public enum OrderType {
  MARKET,
  LIMIT,
  STOP;

  public boolean needsPrice() {
    return this != MARKET;
  }
}
