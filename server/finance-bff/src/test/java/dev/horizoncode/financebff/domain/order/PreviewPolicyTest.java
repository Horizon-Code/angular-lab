package dev.horizoncode.financebff.domain.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class PreviewPolicyTest {

  private static final PreviewPolicy POLICY =
      new PreviewPolicy(Duration.ofMinutes(3), null, new BigDecimal("0.001"), Duration.ofHours(24));
  private static final Instant NOW = Instant.parse("2026-12-03T10:00:00Z");
  private static final Instant CLOSE = Instant.parse("2026-12-03T16:30:00Z");

  @Test
  void a_market_preview_lives_three_minutes_by_default() {
    assertThat(POLICY.expiresAt(OrderType.MARKET, NOW, CLOSE)).isEqualTo(NOW.plusSeconds(180));
  }

  @Test
  void a_limit_preview_lives_until_the_session_closes() {
    assertThat(POLICY.expiresAt(OrderType.LIMIT, NOW, CLOSE)).isEqualTo(CLOSE);
    assertThat(POLICY.expiresAt(OrderType.STOP, NOW, CLOSE)).isEqualTo(CLOSE);
  }

  @Test
  void no_preview_outlives_the_session() {
    Instant oneMinuteBeforeClose = CLOSE.minusSeconds(60);
    assertThat(POLICY.expiresAt(OrderType.MARKET, oneMinuteBeforeClose, CLOSE)).isEqualTo(CLOSE);
    PreviewPolicy capped = new PreviewPolicy(Duration.ofMinutes(3), Duration.ofHours(10), BigDecimal.ZERO, Duration.ofHours(24));
    assertThat(capped.expiresAt(OrderType.LIMIT, NOW, CLOSE)).isEqualTo(CLOSE);
  }

  @Test
  void a_market_expiry_outside_two_to_five_minutes_refuses_to_start() {
    assertThatThrownBy(() -> new PreviewPolicy(Duration.ofMinutes(1), null, BigDecimal.ZERO, Duration.ofHours(24)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new PreviewPolicy(Duration.ofMinutes(6), null, BigDecimal.ZERO, Duration.ofHours(24)))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void price_tolerance_boundary_for_a_buy() {
    // previewed 1,000.00; 0.1 % = 1.00
    assertThat(POLICY.priceMovedAgainstClient(OrderSide.BUY, new BigDecimal("1000.00"), new BigDecimal("1001.00"))).isFalse();
    assertThat(POLICY.priceMovedAgainstClient(OrderSide.BUY, new BigDecimal("1000.00"), new BigDecimal("1001.01"))).isTrue();
    assertThat(POLICY.priceMovedAgainstClient(OrderSide.BUY, new BigDecimal("1000.00"), new BigDecimal("900.00"))).isFalse();
  }

  @Test
  void for_a_sell_receiving_less_is_the_adverse_move() {
    assertThat(POLICY.priceMovedAgainstClient(OrderSide.SELL, new BigDecimal("1000.00"), new BigDecimal("999.00"))).isFalse();
    assertThat(POLICY.priceMovedAgainstClient(OrderSide.SELL, new BigDecimal("1000.00"), new BigDecimal("998.99"))).isTrue();
    assertThat(POLICY.priceMovedAgainstClient(OrderSide.SELL, new BigDecimal("1000.00"), new BigDecimal("1100.00"))).isFalse();
  }
}
