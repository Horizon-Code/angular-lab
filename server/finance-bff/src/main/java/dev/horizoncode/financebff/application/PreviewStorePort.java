package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.Optional;

/** Port: stored previews and the orders placed from them. Every call is scoped to the owner. */
public interface PreviewStorePort {

  /** Stores a new pending preview and marks the client's previous pending one as replaced (BR-7). */
  StoredPreview create(String clientId, NewPreview preview);

  /** The preview, whatever its status, if it belongs to this client. */
  Optional<StoredPreview> find(String clientId, String previewId);

  /** The client's pending preview that has not expired at {@code now}, if any. */
  Optional<StoredPreview> pending(String clientId, Instant now);

  /**
   * Locks the preview row until the surrounding transaction ends, so concurrent confirmations of
   * the same preview run one after another (BR-2). Must be called inside a transaction.
   */
  Optional<StoredPreview> lockForConfirmation(String clientId, String previewId);

  void markDiscarded(String clientId, String previewId, Instant now);

  void markRejected(String clientId, String previewId, RejectionReason reason, Instant now);

  /** Records the order and marks the preview placed, in the caller's transaction. */
  String recordOrder(StoredPreview preview, PlaceOrder.Status status, Money reservedTotal, Instant now);

  record NewPreview(
      PreviewOrder.Command command,
      Money estimatedValue,
      Money fees,
      Money estimatedTotal,
      BigDecimal fxRate,
      boolean consentRequired,
      Instant createdAt,
      Instant expiresAt) {}

  enum Status {
    PENDING,
    PLACED,
    REJECTED,
    DISCARDED,
    REPLACED,
    /** Expired when a newer preview arrived; still answers 410 until the retention ends. */
    EXPIRED
  }

  record StoredPreview(
      String id,
      String clientId,
      PreviewOrder.Command command,
      Money estimatedValue,
      Money fees,
      Money estimatedTotal,
      BigDecimal fxRate,
      boolean consentRequired,
      Instant createdAt,
      Instant expiresAt,
      Status status,
      Instant decidedAt,
      RejectionReason rejectionReason,
      String orderId,
      PlaceOrder.Status orderStatus) {

    public boolean isExpiredAt(Instant now) {
      return !now.isBefore(expiresAt);
    }

    public boolean isUsed() {
      return status == Status.PLACED || status == Status.REJECTED;
    }
  }
}
