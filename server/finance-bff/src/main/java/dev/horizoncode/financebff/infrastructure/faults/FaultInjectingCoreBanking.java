package dev.horizoncode.financebff.infrastructure.faults;

import dev.horizoncode.financebff.application.CoreBankingGateway;
import dev.horizoncode.financebff.infrastructure.corebank.SimulatedCoreBanking;
import java.time.Instant;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Decorator: makes the simulated core bank refuse, ask for consent or reject at confirmation. */
@Component
@Primary
@Profile("faults")
class FaultInjectingCoreBanking implements CoreBankingGateway {

  private final SimulatedCoreBanking delegate;
  private final HeldOrders held;

  FaultInjectingCoreBanking(SimulatedCoreBanking delegate, HeldOrders held) {
    this.delegate = delegate;
    this.held = held;
  }

  @Override
  public Assessment assess(OrderRequest order) {
    FaultScenario scenario = FaultScenario.current();
    if (scenario.rejection() != null) {
      return new Refused(scenario.rejection());
    }
    if (scenario == FaultScenario.REQUIRES_CONSENT) {
      return new Acceptable(true);
    }
    return delegate.assess(order);
  }

  @Override
  public Placement place(String idempotencyKey, OrderRequest order) {
    FaultScenario scenario = FaultScenario.current();
    if (scenario.confirmRejection() != null) {
      return new NotPlaced(scenario.confirmRejection());
    }
    return delegate.place(idempotencyKey, order);
  }

  @Override
  public java.math.BigDecimal executedQuantity(Execution order, java.math.BigDecimal marketPrice, Instant now) {
    // place-held: this order never executes (any later request, whatever its scenario).
    return held.isHeld(order.orderId()) ? java.math.BigDecimal.ZERO : delegate.executedQuantity(order, marketPrice, now);
  }

  @Override
  public Instant sessionClose(String symbol, Instant now) {
    return delegate.sessionClose(symbol, now);
  }
}
