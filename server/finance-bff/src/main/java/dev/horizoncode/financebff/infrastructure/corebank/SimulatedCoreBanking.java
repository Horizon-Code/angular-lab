package dev.horizoncode.financebff.infrastructure.corebank;

import dev.horizoncode.financebff.application.CoreBankingGateway;
import dev.horizoncode.financebff.application.PlaceOrder;
import org.springframework.stereotype.Component;

/**
 * Stand-in for the core bank, which does not exist in this lab. Deterministic: the market is open,
 * no documents are needed and every order is accepted as open. The interesting answers (closed
 * market, rejections, slowness…) are provoked on purpose with the {@code faults} profile.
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
}
