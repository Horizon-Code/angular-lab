package dev.horizoncode.financebff.infrastructure.persistence;

import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.PreviewStorePort;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.HexFormat;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Previews and orders in PostgreSQL. Every query is scoped to the owning client. */
@Repository
class JdbcPreviewStore implements PreviewStorePort {

  private static final SecureRandom RANDOM = new SecureRandom();

  private final JdbcClient jdbc;
  private final Clock clock;

  JdbcPreviewStore(JdbcClient jdbc, Clock clock) {
    this.jdbc = jdbc;
    this.clock = clock;
  }

  @Override
  public StoredPreview save(String clientId, PreviewOrder.Command c) {
    String id = newPreviewId();
    jdbc.sql(
            """
            INSERT INTO order_preview (id, client_id, symbol, side, order_type, quantity, limit_price, cash_account_id, created_at)
            VALUES (:id, :client, :symbol, :side, :type, :quantity, :price, :account, :now)
            """)
        .param("id", id)
        .param("client", clientId)
        .param("symbol", c.symbol())
        .param("side", c.side().name())
        .param("type", c.type().name())
        .param("quantity", c.quantity())
        .param("price", c.price())
        .param("account", c.cashAccountId())
        .param("now", Timestamp.from(clock.instant()))
        .update();
    return new StoredPreview(id, clientId, c);
  }

  @Override
  public Optional<StoredPreview> find(String clientId, String previewId) {
    return jdbc.sql(
            """
            SELECT id, client_id, symbol, side, order_type, quantity, limit_price, cash_account_id
            FROM order_preview WHERE id = :id AND client_id = :client
            """)
        .param("id", previewId)
        .param("client", clientId)
        .query(
            (rs, row) ->
                new StoredPreview(
                    rs.getString("id"),
                    rs.getString("client_id"),
                    new PreviewOrder.Command(
                        rs.getString("symbol"),
                        OrderSide.valueOf(rs.getString("side")),
                        OrderType.valueOf(rs.getString("order_type")),
                        JdbcReferenceData.plain(rs.getBigDecimal("quantity")),
                        rs.getBigDecimal("limit_price") == null ? null : JdbcReferenceData.plain(rs.getBigDecimal("limit_price")),
                        rs.getString("cash_account_id"))))
        .optional();
  }

  /**
   * {@code ON CONFLICT (preview_id) DO NOTHING}: two concurrent confirmations race on the unique
   * constraint, one wins, and both read back the same row. Relies on PostgreSQL's default READ
   * COMMITTED: the loser waits for the winner's commit and its next statement sees the row. (Under
   * REPEATABLE READ the loser would get a serialization error instead.) Each statement autocommits.
   */
  @Override
  public PlacedOrder recordOnce(StoredPreview preview, PlaceOrder.Status status) {
    PreviewOrder.Command c = preview.command();
    jdbc.sql(
            """
            INSERT INTO client_order (id, preview_id, client_id, cash_account_id, symbol, side, order_type, quantity,
                                      limit_price, status, created_at)
            SELECT 'ORD-' || LPAD(n::text, GREATEST(6, LENGTH(n::text)), '0'), :preview, :client, :account, :symbol, :side,
                   :type, :quantity, :price, :status, :now
            FROM (SELECT nextval('client_order_seq') AS n) seq
            ON CONFLICT (preview_id) DO NOTHING
            """)
        .param("preview", preview.id())
        .param("client", preview.clientId())
        .param("account", c.cashAccountId())
        .param("symbol", c.symbol())
        .param("side", c.side().name())
        .param("type", c.type().name())
        .param("quantity", c.quantity())
        .param("price", c.price())
        .param("status", status.name())
        .param("now", Timestamp.from(clock.instant()))
        .update();
    return jdbc.sql("SELECT id, status FROM client_order WHERE preview_id = :preview AND client_id = :client")
        .param("preview", preview.id())
        .param("client", preview.clientId())
        .query((rs, row) -> new PlacedOrder(rs.getString("id"), PlaceOrder.Status.valueOf(rs.getString("status"))))
        .single();
  }

  /** 128 random bits: opaque and unguessable, because it travels in the URL. */
  private static String newPreviewId() {
    byte[] bytes = new byte[16];
    RANDOM.nextBytes(bytes);
    return "pv_" + HexFormat.of().formatHex(bytes);
  }
}
