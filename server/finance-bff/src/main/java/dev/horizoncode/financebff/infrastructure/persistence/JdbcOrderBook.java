package dev.horizoncode.financebff.infrastructure.persistence;

import dev.horizoncode.financebff.application.OrderBookPort;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderStatus;
import dev.horizoncode.financebff.domain.order.OrderType;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Placed orders in PostgreSQL. Every query is scoped by client; every write checks the version it
 * read and bumps it, so a write can never silently overwrite a newer state.
 */
@Repository
class JdbcOrderBook implements OrderBookPort {

  private static final String SELECT =
      """
      SELECT o.id, o.client_id, o.cash_account_id, o.symbol, i.name AS instrument_name, i.currency AS trading_currency,
             o.side, o.order_type,
             o.quantity, o.filled_quantity, o.limit_price, o.average_fill_price, o.status, o.estimated_total,
             o.total_currency, o.fees_charged, o.version, o.created_at, o.updated_at
      FROM client_order o
      JOIN instrument i ON i.symbol = o.symbol
      """;

  private final JdbcClient jdbc;

  JdbcOrderBook(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public List<StoredOrder> list(String clientId) {
    return jdbc.sql(SELECT + " WHERE o.client_id = :client ORDER BY o.created_at DESC, o.id DESC")
        .param("client", clientId)
        .query(this::order)
        .list();
  }

  @Override
  public Optional<StoredOrder> find(String clientId, String orderId) {
    return jdbc.sql(SELECT + " WHERE o.client_id = :client AND o.id = :id")
        .param("client", clientId)
        .param("id", orderId)
        .query(this::order)
        .optional();
  }

  @Override
  public Optional<StoredOrder> lock(String clientId, String orderId) {
    return jdbc.sql(SELECT + " WHERE o.client_id = :client AND o.id = :id FOR UPDATE OF o")
        .param("client", clientId)
        .param("id", orderId)
        .query(this::order)
        .optional();
  }

  @Override
  public List<StoredOrder> lockUnsettled(String clientId) {
    return jdbc.sql(
            SELECT
                + " WHERE o.client_id = :client AND o.status IN ('OPEN', 'PARTIALLY_EXECUTED')"
                + " ORDER BY o.created_at, o.id FOR UPDATE OF o")
        .param("client", clientId)
        .query(this::order)
        .list();
  }

  @Override
  public void recordExecution(
      StoredOrder order,
      BigDecimal filledQuantity,
      OrderStatus status,
      BigDecimal averageFillPrice,
      Money cashDelta,
      Money feeCharged,
      BigDecimal positionDelta,
      Instant now) {
    write(
        jdbc.sql(
                """
                UPDATE client_order
                SET filled_quantity = :filled, status = :status, average_fill_price = :average,
                    fees_charged = fees_charged + :fee, version = version + 1, updated_at = :now
                WHERE id = :id AND client_id = :client AND version = :version
                """)
            .param("filled", filledQuantity)
            .param("status", status.name())
            .param("average", averageFillPrice)
            .param("fee", feeCharged.amount())
            .param("now", Timestamp.from(now))
            .param("id", order.id())
            .param("client", order.clientId())
            .param("version", order.version())
            .update(),
        order);
    jdbc.sql("UPDATE cash_account SET available = available + :delta WHERE id = :account AND client_id = :client")
        .param("delta", cashDelta.amount())
        .param("account", order.cashAccountId())
        .param("client", order.clientId())
        .update();
    jdbc.sql(
            """
            INSERT INTO position (client_id, symbol, quantity) VALUES (:client, :symbol, GREATEST(:delta, 0))
            ON CONFLICT (client_id, symbol) DO UPDATE SET quantity = position.quantity + :delta
            """)
        .param("client", order.clientId())
        .param("symbol", order.symbol())
        .param("delta", positionDelta)
        .update();
  }

  @Override
  public void amend(StoredOrder order, BigDecimal quantity, BigDecimal price, Money estimatedTotal, Instant now) {
    write(
        jdbc.sql(
                """
                UPDATE client_order
                SET quantity = :quantity, limit_price = :price, estimated_total = :total, total_currency = :currency,
                    version = version + 1, updated_at = :now
                WHERE id = :id AND client_id = :client AND version = :version
                """)
            .param("quantity", quantity)
            .param("price", price)
            .param("total", estimatedTotal.amount())
            .param("currency", estimatedTotal.currency().code())
            .param("now", Timestamp.from(now))
            .param("id", order.id())
            .param("client", order.clientId())
            .param("version", order.version())
            .update(),
        order);
  }

  @Override
  public void cancel(StoredOrder order, Instant now) {
    write(
        jdbc.sql(
                """
                UPDATE client_order SET status = 'CANCELLED', version = version + 1, updated_at = :now
                WHERE id = :id AND client_id = :client AND version = :version
                """)
            .param("now", Timestamp.from(now))
            .param("id", order.id())
            .param("client", order.clientId())
            .param("version", order.version())
            .update(),
        order);
  }

  /** The row was locked at that version: anything else is a bug, not a conflict to report. */
  private static void write(int rows, StoredOrder order) {
    if (rows != 1) {
      throw new IllegalStateException("Order " + order.id() + " changed under a lock (version " + order.version() + ")");
    }
  }

  private StoredOrder order(ResultSet rs, int row) throws SQLException {
    Currency currency = JdbcReferenceData.currency(rs.getString("total_currency"));
    BigDecimal price = rs.getBigDecimal("limit_price");
    BigDecimal average = rs.getBigDecimal("average_fill_price");
    return new StoredOrder(
        rs.getString("id"),
        rs.getString("client_id"),
        rs.getString("cash_account_id"),
        rs.getString("symbol"),
        rs.getString("instrument_name"),
        JdbcReferenceData.currency(rs.getString("trading_currency")),
        OrderSide.valueOf(rs.getString("side")),
        OrderType.valueOf(rs.getString("order_type")),
        JdbcReferenceData.plain(rs.getBigDecimal("quantity")),
        JdbcReferenceData.plain(rs.getBigDecimal("filled_quantity")),
        price == null ? null : JdbcReferenceData.plain(price),
        average == null ? null : JdbcReferenceData.plain(average),
        OrderStatus.valueOf(rs.getString("status")),
        Money.of(rs.getBigDecimal("estimated_total"), currency),
        Money.of(rs.getBigDecimal("fees_charged"), currency),
        rs.getInt("version"),
        rs.getTimestamp("created_at").toInstant(),
        rs.getTimestamp("updated_at").toInstant());
  }
}
