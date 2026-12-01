package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.util.List;
import java.util.Optional;

/** Port: instruments, the client's cash account and exchange rates. */
public interface ReferenceDataPort {

  List<Instrument> instruments();

  Optional<Instrument> instrument(String symbol);

  Optional<CashAccount> cashAccount(String id);

  /** The client's default cash account. */
  CashAccount defaultCashAccount();

  RateTable rates();
}
