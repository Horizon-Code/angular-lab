package dev.horizoncode.financebff.infrastructure.corebank;

import dev.horizoncode.financebff.application.CoreBankingGateway;
import dev.horizoncode.financebff.application.PlaceOrder;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import org.springframework.stereotype.Component;

/**
 * Stand-in for the core bank, which does not exist in this lab. Deterministic: the market is open,
 * no documents are needed, every order is accepted as open and then executed on a fixed schedule
 * ({@link ExecutionSchedule}), and the trading session of every instrument ends at midnight UTC. The interesting answers (closed market, rejections, slowness…)
 * are provoked on purpose with the {@code faults} profile.
 */
@Component
public class SimulatedCoreBanking implements CoreBankingGateway {

  @Override
  public Assessment assess(OrderRequest order) {
    return new Acceptable(false);
  }

  @Override
  public Placement place(String idempotencyKey, OrderRequest order) {
    return new Placed(PlaceOrder.Status.OPEN);
  }

  /** See {@link ExecutionSchedule}: market at once, limit/stop in two steps while the price allows. */
  @Override
  public BigDecimal executedQuantity(Execution order, BigDecimal marketPrice, Instant now) {
    return ExecutionSchedule.executedBy(order, marketPrice, now);
  }

  @Override
  public Instant sessionClose(String symbol, Instant now) {
    return LocalDate.ofInstant(now, ZoneOffset.UTC).plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC);
  }
}
