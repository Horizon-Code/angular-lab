package dev.horizoncode.financebff.infrastructure.memory;

import dev.horizoncode.financebff.application.ReferenceDataPort;
import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Component;

/**
 * Illustrative reference data held in memory. Names and prices are invented. Replaced by
 * PostgreSQL in phase 3; the port stays.
 */
@Component
class InMemoryReferenceData implements ReferenceDataPort {

  private static final List<Instrument> INSTRUMENTS =
      List.of(
          new Instrument("VWCE", "Global equity ETF (EUR)", new BigDecimal("128.40"), Currency.EUR, new BigDecimal("0.02"), new BigDecimal("12")),
          new Instrument("ACME", "Acme Corp (USD)", new BigDecimal("212.35"), Currency.USD, new BigDecimal("0.01"), BigDecimal.ZERO),
          new Instrument("BRIT", "British Utilities (London, quoted in pence)", new BigDecimal("1245"), Currency.GBp, new BigDecimal("0.5"), new BigDecimal("40")));

  private static final CashAccount CASH_ACCOUNT =
      new CashAccount("cash-eur-1", "Everyday account (EUR)", Money.of("5000.00", Currency.EUR));

  private static final RateTable RATES;

  static {
    Map<String, BigDecimal> rates = new LinkedHashMap<>();
    rates.put("USD->EUR", new BigDecimal("0.92"));
    rates.put("GBP->EUR", new BigDecimal("1.17"));
    RATES = RateTable.of(rates);
  }

  @Override
  public List<Instrument> instruments() {
    return INSTRUMENTS;
  }

  @Override
  public Optional<Instrument> instrument(String symbol) {
    return INSTRUMENTS.stream().filter(i -> i.symbol().equals(symbol)).findFirst();
  }

  @Override
  public Optional<CashAccount> cashAccount(String id) {
    return CASH_ACCOUNT.id().equals(id) ? Optional.of(CASH_ACCOUNT) : Optional.empty();
  }

  @Override
  public CashAccount defaultCashAccount() {
    return CASH_ACCOUNT;
  }

  @Override
  public RateTable rates() {
    return RATES;
  }
}
