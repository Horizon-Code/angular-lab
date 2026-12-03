package dev.horizoncode.financebff.domain.order;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;

/**
 * The rules of a stored preview (spec banking-review-server-preview, BR-4, BR-5).
 *
 * @param marketTtl how long a market-order preview lives: 2–5 minutes (default 3)
 * @param limitTtl optional cap for limit/stop previews; null means "until the session closes"
 * @param priceTolerance how far the re-priced total may move against the client before the
 *     confirmation is refused (0.001 = 0.1 %, decided by Rubén on 3 Dec 2026)
 * @param retention how long the outcome of a used or expired preview is remembered (409/410)
 */
public record PreviewPolicy(Duration marketTtl, Duration limitTtl, BigDecimal priceTolerance, Duration retention) {

  public static final Duration MIN_MARKET_TTL = Duration.ofMinutes(2);
  public static final Duration MAX_MARKET_TTL = Duration.ofMinutes(5);

  public PreviewPolicy {
    Objects.requireNonNull(marketTtl, "marketTtl");
    Objects.requireNonNull(priceTolerance, "priceTolerance");
    Objects.requireNonNull(retention, "retention");
    if (marketTtl.compareTo(MIN_MARKET_TTL) < 0 || marketTtl.compareTo(MAX_MARKET_TTL) > 0) {
      throw new IllegalArgumentException("Market preview expiry must be between 2 and 5 minutes, was " + marketTtl);
    }
    if (limitTtl != null && (limitTtl.isNegative() || limitTtl.isZero())) {
      throw new IllegalArgumentException("Limit preview expiry must be positive");
    }
    if (priceTolerance.signum() < 0) {
      throw new IllegalArgumentException("Price tolerance must not be negative");
    }
  }

  /** When a preview created at {@code created} expires. Never after the session closes. */
  public Instant expiresAt(OrderType type, Instant created, Instant sessionClose) {
    Instant byType =
        type == OrderType.MARKET
            ? created.plus(marketTtl)
            : (limitTtl == null ? sessionClose : created.plus(limitTtl));
    return byType.isAfter(sessionClose) ? sessionClose : byType;
  }

  /**
   * True when the re-priced total moved against the client by more than the tolerance: higher
   * for a buy (they pay more), lower for a sell (they receive less).
   */
  public boolean priceMovedAgainstClient(OrderSide side, BigDecimal previewedTotal, BigDecimal currentTotal) {
    BigDecimal allowed = previewedTotal.abs().multiply(priceTolerance);
    BigDecimal adverse =
        side == OrderSide.BUY ? currentTotal.subtract(previewedTotal) : previewedTotal.subtract(currentTotal);
    return adverse.compareTo(allowed) > 0;
  }
}
