package dev.horizoncode.financebff.infrastructure.persistence;

import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.PreviewStorePort;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Previews and orders in PostgreSQL. Every query is scoped to the owning client. */
@Repository
public class JdbcPreviewStore implements PreviewStorePort {

  private static final SecureRandom RANDOM = new SecureRandom();

  private static final String SELECT =
      """
      SELECT p.id, p.client_id, p.symbol, p.side, p.order_type, p.quantity, p.limit_price, p.cash_account_id,
             p.estimated_value, p.fees, p.estimated_total, p.total_currency, p.fx_rate, p.consent_required,
             p.created_at, p.expires_at, p.status, p.decided_at, p.rejection_reason, p.order_id, o.placement_status AS order_status
      FROM order_preview p
      LEFT JOIN client_order o ON o.id = p.order_id AND o.client_id = p.client_id
      """;

  private final JdbcClient jdbc;

  JdbcPreviewStore(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public StoredPreview create(String clientId, NewPreview n) {
    // Two previews created at the same time for one client run one after another (lock until commit).
    jdbc.sql("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(:client))) l").param("client", clientId).query(Integer.class).single();
    // BR-7: the previous pending preview is replaced. One that already expired stays "expired" (410 for 24 h),
    // it is not "replaced" (404). The partial unique index allows only one PENDING row.
    jdbc.sql(
            """
            UPDATE order_preview
            SET status = CASE WHEN expires_at > :now THEN 'REPLACED' ELSE 'EXPIRED' END,
                decided_at = CASE WHEN expires_at > :now THEN :now ELSE expires_at END
            WHERE client_id = :client AND status = 'PENDING'
            """)
        .param("client", clientId)
        .param("now", Timestamp.from(n.createdAt()))
        .update();
    String id = newPreviewId();
    PreviewOrder.Command c = n.command();
    jdbc.sql(
            """
            INSERT INTO order_preview (id, client_id, symbol, side, order_type, quantity, limit_price, cash_account_id,
                                       created_at, expires_at, estimated_value, fees, estimated_total, total_currency,
                                       fx_rate, consent_required, status)
            VALUES (:id, :client, :symbol, :side, :type, :quantity, :price, :account,
                    :created, :expires, :value, :fees, :total, :currency, :fx, :consent, 'PENDING')
            """)
        .param("id", id)
        .param("client", clientId)
        .param("symbol", c.symbol())
        .param("side", c.side().name())
        .param("type", c.type().name())
        .param("quantity", c.quantity())
        .param("price", c.price())
        .param("account", c.cashAccountId())
        .param("created", Timestamp.from(n.createdAt()))
        .param("expires", Timestamp.from(n.expiresAt()))
        .param("value", n.estimatedValue().amount())
        .param("fees", n.fees().amount())
        .param("total", n.estimatedTotal().amount())
        .param("currency", n.estimatedTotal().currency().code())
        .param("fx", n.fxRate())
        .param("consent", n.consentRequired())
        .update();
    return find(clientId, id).orElseThrow();
  }

  @Override
  public Optional<StoredPreview> find(String clientId, String previewId) {
    return jdbc.sql(SELECT + " WHERE p.id = :id AND p.client_id = :client")
        .param("id", previewId)
        .param("client", clientId)
        .query(this::preview)
        .optional();
  }

  @Override
  public Optional<StoredPreview> pending(String clientId, Instant now) {
    return jdbc.sql(SELECT + " WHERE p.client_id = :client AND p.status = 'PENDING' AND p.expires_at > :now")
        .param("client", clientId)
        .param("now", Timestamp.from(now))
        .query(this::preview)
        .optional();
  }

  /**
   * A second confirmation waits on the row lock until the first one commits. The preview is then
   * read by a <em>new</em> statement: a {@code SELECT … JOIN … FOR UPDATE} that waited would see the
   * locked row re-checked but the joined order from its old snapshot (order status missing).
   */
  @Override
  public Optional<StoredPreview> lockForConfirmation(String clientId, String previewId) {
    boolean exists =
        jdbc.sql("SELECT 1 FROM order_preview WHERE id = :id AND client_id = :client FOR UPDATE")
            .param("id", previewId)
            .param("client", clientId)
            .query(Integer.class)
            .optional()
            .isPresent();
    return exists ? find(clientId, previewId) : Optional.empty();
  }

  @Override
  public void markDiscarded(String clientId, String previewId, Instant now) {
    jdbc.sql("UPDATE order_preview SET status = 'DISCARDED', decided_at = :now WHERE id = :id AND client_id = :client AND status IN ('PENDING', 'EXPIRED')")
        .param("id", previewId)
        .param("client", clientId)
        .param("now", Timestamp.from(now))
        .update();
  }

  @Override
  public void markRejected(String clientId, String previewId, RejectionReason reason, Instant now) {
    jdbc.sql(
            """
            UPDATE order_preview SET status = 'REJECTED', rejection_reason = :reason, decided_at = :now
            WHERE id = :id AND client_id = :client AND status = 'PENDING'
            """)
        .param("id", previewId)
        .param("client", clientId)
        .param("reason", reason.name())
        .param("now", Timestamp.from(now))
        .update();
  }

  @Override
  public String recordOrder(StoredPreview preview, PlaceOrder.Status status, Money reservedTotal, Instant now) {
    PreviewOrder.Command c = preview.command();
    String orderId =
        jdbc.sql(
                """
                INSERT INTO client_order (id, preview_id, client_id, cash_account_id, symbol, side, order_type, quantity,
                                          limit_price, status, placement_status, created_at, updated_at, estimated_total, total_currency)
                SELECT 'ORD-' || LPAD(n::text, GREATEST(6, LENGTH(n::text)), '0'), :preview, :client, :account, :symbol,
                       :side, :type, :quantity, :price, :status, :status, :now, :now, :total, :currency
                FROM (SELECT nextval('client_order_seq') AS n) seq
                RETURNING id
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
            .param("now", Timestamp.from(now))
            .param("total", reservedTotal.amount())
            .param("currency", reservedTotal.currency().code())
            .query(String.class)
            .single();
    jdbc.sql(
            """
            UPDATE order_preview SET status = 'PLACED', order_id = :order, decided_at = :now
            WHERE id = :id AND client_id = :client AND status = 'PENDING'
            """)
        .param("order", orderId)
        .param("id", preview.id())
        .param("client", preview.clientId())
        .param("now", Timestamp.from(now))
        .update();
    return orderId;
  }

  private StoredPreview preview(ResultSet rs, int row) throws SQLException {
    var currency = JdbcReferenceData.currency(rs.getString("total_currency"));
    BigDecimal price = rs.getBigDecimal("limit_price");
    BigDecimal fx = rs.getBigDecimal("fx_rate");
    String reason = rs.getString("rejection_reason");
    String orderStatus = rs.getString("order_status");
    Timestamp decided = rs.getTimestamp("decided_at");
    return new StoredPreview(
        rs.getString("id"),
        rs.getString("client_id"),
        new PreviewOrder.Command(
            rs.getString("symbol"),
            OrderSide.valueOf(rs.getString("side")),
            OrderType.valueOf(rs.getString("order_type")),
            JdbcReferenceData.plain(rs.getBigDecimal("quantity")),
            price == null ? null : JdbcReferenceData.plain(price),
            rs.getString("cash_account_id")),
        Money.of(rs.getBigDecimal("estimated_value"), currency),
        Money.of(rs.getBigDecimal("fees"), currency),
        Money.of(rs.getBigDecimal("estimated_total"), currency),
        fx == null ? null : JdbcReferenceData.plain(fx),
        rs.getBoolean("consent_required"),
        rs.getTimestamp("created_at").toInstant(),
        rs.getTimestamp("expires_at").toInstant(),
        Status.valueOf(rs.getString("status")),
        decided == null ? null : decided.toInstant(),
        reason == null ? null : RejectionReason.valueOf(reason),
        rs.getString("order_id"),
        orderStatus == null ? null : PlaceOrder.Status.valueOf(orderStatus));
  }

  /** 128 random bits, URL-safe: opaque and unguessable, because it travels in the URL. Never "pending". */
  private static String newPreviewId() {
    byte[] bytes = new byte[16];
    RANDOM.nextBytes(bytes);
    return "pv_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }
}
