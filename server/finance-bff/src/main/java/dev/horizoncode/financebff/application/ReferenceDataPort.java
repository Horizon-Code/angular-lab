package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.util.List;
import java.util.Optional;

/** Port: instruments (with what the client can sell), cash accounts and exchange rates. */
public interface ReferenceDataPort {

  List<Instrument> instruments(String clientId);

  Optional<Instrument> instrument(String clientId, String symbol);

  Optional<CashAccount> cashAccount(String clientId, String cashAccountId);

  /** Empty for a client who has no default cash account yet. */
  Optional<CashAccount> defaultCashAccount(String clientId);

  RateTable rates();
}
