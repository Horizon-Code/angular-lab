package dev.horizoncode.financebff.infrastructure.faults;

import dev.horizoncode.financebff.application.ReferenceDataPort;
import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.RateTable;
import dev.horizoncode.financebff.infrastructure.persistence.JdbcReferenceData;
import java.util.List;
import java.util.Optional;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Decorator: an empty instrument list when the scenario is {@code empty}. */
@Component
@Primary
@Profile("faults")
class FaultInjectingReferenceData implements ReferenceDataPort {

  private final JdbcReferenceData delegate;

  FaultInjectingReferenceData(JdbcReferenceData delegate) {
    this.delegate = delegate;
  }

  @Override
  public List<Instrument> instruments(String clientId) {
    return FaultScenario.current() == FaultScenario.EMPTY ? List.of() : delegate.instruments(clientId);
  }

  @Override
  public Optional<Instrument> instrument(String clientId, String symbol) {
    return delegate.instrument(clientId, symbol);
  }

  @Override
  public Optional<CashAccount> cashAccount(String clientId, String cashAccountId) {
    return delegate.cashAccount(clientId, cashAccountId);
  }

  @Override
  public Optional<CashAccount> defaultCashAccount(String clientId) {
    return delegate.defaultCashAccount(clientId);
  }

  @Override
  public RateTable rates() {
    return delegate.rates();
  }
}
