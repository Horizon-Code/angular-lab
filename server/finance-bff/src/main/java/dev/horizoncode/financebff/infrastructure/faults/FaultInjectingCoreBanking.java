package dev.horizoncode.financebff.infrastructure.faults;

import dev.horizoncode.financebff.application.CoreBankingGateway;
import dev.horizoncode.financebff.infrastructure.corebank.SimulatedCoreBanking;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Decorator: makes the simulated core bank refuse or ask for consent when a scenario says so. */
@Component
@Primary
@Profile("faults")
class FaultInjectingCoreBanking implements CoreBankingGateway {

  private final SimulatedCoreBanking delegate;

  FaultInjectingCoreBanking(SimulatedCoreBanking delegate) {
    this.delegate = delegate;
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
    return delegate.place(idempotencyKey, order);
  }
}
