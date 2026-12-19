package dev.horizoncode.financebff.infrastructure.persistence;

import dev.horizoncode.financebff.application.ReferenceDataPort;
import dev.horizoncode.financebff.domain.catalog.CashAccount;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Reference data from PostgreSQL, with plain SQL (Spring's JdbcClient). */
@Repository
public class JdbcReferenceData implements ReferenceDataPort {

  /** What the client can sell: held quantity minus quantity already in open sell orders. */
  private static final String INSTRUMENTS =
      """
      SELECT i.symbol, i.name, i.price, i.currency, i.tick_size,
             GREATEST(COALESCE(p.quantity, 0) - COALESCE(o.selling, 0), 0) AS held
      FROM instrument i
      LEFT JOIN position p ON p.symbol = i.symbol AND p.client_id = :client
      LEFT JOIN (SELECT symbol, SUM(quantity - filled_quantity) AS selling FROM client_order
                 WHERE client_id = :client AND side = 'SELL' AND status IN ('OPEN', 'PARTIALLY_EXECUTED')
                 GROUP BY symbol) o ON o.symbol = i.symbol
      """;

  /**
   * Buying power (BR-9): cash minus what the client's open buy orders on that account reserve. An
   * open buy reserves the share of its estimate still to execute (same rounding as
   * OrderAmendment.remainingShare); an executed or cancelled order reserves nothing.
   */
  private static final String CASH_ACCOUNTS =
      """
      SELECT a.id, a.name, a.currency, a.available - COALESCE(r.reserved, 0) AS available
      FROM cash_account a
      LEFT JOIN (SELECT client_id, cash_account_id, total_currency,
                        SUM(ROUND(estimated_total * (quantity - filled_quantity) / quantity, 2)) AS reserved
                 FROM client_order
                 WHERE side = 'BUY' AND status IN ('OPEN', 'PARTIALLY_EXECUTED')
                 GROUP BY client_id, cash_account_id, total_currency) r
             ON r.cash_account_id = a.id AND r.client_id = a.client_id AND r.total_currency = a.currency
      """;

  private final JdbcClient jdbc;

  JdbcReferenceData(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public List<Instrument> instruments(String clientId) {
    return jdbc.sql(INSTRUMENTS + " ORDER BY i.display_order").param("client", clientId).query(this::instrument).list();
  }

  @Override
  public Optional<Instrument> instrument(String clientId, String symbol) {
    return jdbc.sql(INSTRUMENTS + " WHERE i.symbol = :symbol")
        .param("client", clientId)
        .param("symbol", symbol)
        .query(this::instrument)
        .optional();
  }

  @Override
  public Optional<CashAccount> cashAccount(String clientId, String cashAccountId) {
    return jdbc.sql(CASH_ACCOUNTS + " WHERE a.client_id = :client AND a.id = :id")
        .param("client", clientId)
        .param("id", cashAccountId)
        .query(this::cashAccount)
        .optional();
  }

  @Override
  public Optional<CashAccount> defaultCashAccount(String clientId) {
    return jdbc.sql(CASH_ACCOUNTS + " WHERE a.client_id = :client AND a.is_default")
        .param("client", clientId)
        .query(this::cashAccount)
        .optional();
  }

  @Override
  public RateTable rates() {
    Map<String, BigDecimal> rates = new LinkedHashMap<>();
    jdbc.sql("SELECT base_currency, quote_currency, rate FROM fx_rate ORDER BY base_currency, quote_currency")
        .query(rs -> {
          rates.put(rs.getString("base_currency") + "->" + rs.getString("quote_currency"), plain(rs.getBigDecimal("rate")));
        });
    return RateTable.of(rates);
  }

  private Instrument instrument(ResultSet rs, int row) throws SQLException {
    return new Instrument(
        rs.getString("symbol"),
        rs.getString("name"),
        plain(rs.getBigDecimal("price")),
        currency(rs.getString("currency")),
        plain(rs.getBigDecimal("tick_size")),
        plain(rs.getBigDecimal("held")));
  }

  private CashAccount cashAccount(ResultSet rs, int row) throws SQLException {
    return new CashAccount(
        rs.getString("id"),
        rs.getString("name"),
        Money.of(rs.getBigDecimal("available"), currency(rs.getString("currency"))));
  }

  static Currency currency(String code) {
    return Currency.fromCode(code).orElseThrow(() -> new IllegalStateException("Unknown currency in database: " + code));
  }

  /** NUMERIC(19,6) comes back as 128.400000; the API shows 128.4. Never scientific notation. */
  static BigDecimal plain(BigDecimal value) {
    BigDecimal stripped = value.stripTrailingZeros();
    return stripped.scale() < 0 ? stripped.setScale(0) : stripped;
  }
}
