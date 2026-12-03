package dev.horizoncode.financebff.infrastructure.faults;

import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewStorePort;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.order.RejectionReason;
import dev.horizoncode.financebff.infrastructure.persistence.JdbcPreviewStore;
import java.time.Instant;
import java.util.Optional;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Decorator: a preview that looks expired or unknown when the scenario says so. */
@Component
@Primary
@Profile("faults")
class FaultInjectingPreviewStore implements PreviewStorePort {

  private final JdbcPreviewStore delegate;

  FaultInjectingPreviewStore(JdbcPreviewStore delegate) {
    this.delegate = delegate;
  }

  @Override
  public StoredPreview create(String clientId, NewPreview preview) {
    return delegate.create(clientId, preview);
  }

  @Override
  public Optional<StoredPreview> find(String clientId, String previewId) {
    return twist(delegate.find(clientId, previewId));
  }

  @Override
  public Optional<StoredPreview> pending(String clientId, Instant now) {
    FaultScenario scenario = FaultScenario.current();
    if (scenario == FaultScenario.PREVIEW_EXPIRED || scenario == FaultScenario.PREVIEW_NOT_FOUND) {
      return Optional.empty();
    }
    return delegate.pending(clientId, now);
  }

  @Override
  public Optional<StoredPreview> lockForConfirmation(String clientId, String previewId) {
    return twist(delegate.lockForConfirmation(clientId, previewId));
  }

  @Override
  public void markDiscarded(String clientId, String previewId, Instant now) {
    delegate.markDiscarded(clientId, previewId, now);
  }

  @Override
  public void markRejected(String clientId, String previewId, RejectionReason reason, Instant now) {
    delegate.markRejected(clientId, previewId, reason, now);
  }

  @Override
  public String recordOrder(StoredPreview preview, PlaceOrder.Status status, Money reservedTotal, Instant now) {
    return delegate.recordOrder(preview, status, reservedTotal, now);
  }

  private static Optional<StoredPreview> twist(Optional<StoredPreview> found) {
    return switch (FaultScenario.current()) {
      case PREVIEW_NOT_FOUND -> Optional.empty();
      case PREVIEW_EXPIRED -> found.filter(p -> p.status() == Status.PENDING).map(FaultInjectingPreviewStore::expired);
      default -> found;
    };
  }

  private static StoredPreview expired(StoredPreview p) {
    return new StoredPreview(
        p.id(), p.clientId(), p.command(), p.estimatedValue(), p.fees(), p.estimatedTotal(), p.fxRate(),
        p.consentRequired(), p.createdAt(), p.createdAt(), p.status(), p.decidedAt(), p.rejectionReason(),
        p.orderId(), p.orderStatus());
  }
}
