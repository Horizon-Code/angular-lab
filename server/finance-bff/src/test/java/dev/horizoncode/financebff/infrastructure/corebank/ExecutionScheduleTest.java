package dev.horizoncode.financebff.infrastructure.corebank;

import static org.assertj.core.api.Assertions.assertThat;

import dev.horizoncode.financebff.application.CoreBankingGateway;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import java.math.BigDecimal;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** The simulated bank's execution schedule: deterministic, so tests and demos can rely on it. */
class ExecutionScheduleTest {

  private static final Instant T0 = Instant.parse("2026-12-19T10:00:00Z");

  private static CoreBankingGateway.Execution order(OrderType type, OrderSide side, String quantity, String price) {
    return new CoreBankingGateway.Execution("ORD-1", type, side, new BigDecimal(quantity), price == null ? null : new BigDecimal(price), T0);
  }

  private static BigDecimal at(CoreBankingGateway.Execution order, String market, long seconds) {
    return ExecutionSchedule.executedBy(order, new BigDecimal(market), T0.plusSeconds(seconds));
  }

  @Test
  void marketOrdersExecuteWholeAfterFiveSeconds() {
    CoreBankingGateway.Execution market = order(OrderType.MARKET, OrderSide.BUY, "7", null);
    assertThat(at(market, "100", 4)).isZero();
    assertThat(at(market, "100", 5)).isEqualByComparingTo("7");
  }

  @Test
  void limitOrdersExecuteInTwoHalvesWhileThePriceAllows() {
    CoreBankingGateway.Execution limit = order(OrderType.LIMIT, OrderSide.BUY, "5", "100");
    assertThat(at(limit, "100", 4)).isZero();
    assertThat(at(limit, "100", 5)).isEqualByComparingTo("2");
    assertThat(at(limit, "100", 64)).isEqualByComparingTo("2");
    assertThat(at(limit, "100", 65)).isEqualByComparingTo("5");
  }

  @Test
  void aSingleUnitExecutesWholeAtTheFirstStep() {
    assertThat(at(order(OrderType.LIMIT, OrderSide.BUY, "1", "100"), "99", 5)).isEqualByComparingTo("1");
  }

  @Test
  void nothingExecutesWhileThePriceDoesNotAllow() {
    assertThat(at(order(OrderType.LIMIT, OrderSide.BUY, "4", "90"), "100", 600)).isZero();
  }

  @ParameterizedTest
  @CsvSource({
    "LIMIT, BUY, 100, 99, true", "LIMIT, BUY, 100, 101, false",
    "LIMIT, SELL, 100, 101, true", "LIMIT, SELL, 100, 99, false",
    "STOP, BUY, 100, 101, true", "STOP, BUY, 100, 99, false",
    "STOP, SELL, 100, 99, true", "STOP, SELL, 100, 101, false"
  })
  void priceConditions(OrderType type, OrderSide side, String limit, String market, boolean holds) {
    assertThat(ExecutionSchedule.conditionHolds(order(type, side, "2", limit), new BigDecimal(market))).isEqualTo(holds);
  }
}
