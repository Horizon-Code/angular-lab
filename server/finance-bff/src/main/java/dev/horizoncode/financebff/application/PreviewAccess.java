package dev.horizoncode.financebff.application;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * The check order for every request about a preview id (spec, API contract): not the owner's or
 * not known → 404; discarded, replaced or older than the retention → 404; already confirmed → 409;
 * expired → 410; otherwise usable.
 */
final class PreviewAccess {

  private PreviewAccess() {}

  static PreviewStorePort.StoredPreview usable(
      PreviewStorePort.StoredPreview preview, Instant now, Duration retention) {
    switch (preview.status()) {
      case DISCARDED, REPLACED -> throw new PreviewNotFoundException(preview.id());
      case PLACED, REJECTED -> {
        if (preview.decidedAt() != null && now.isAfter(preview.decidedAt().plus(retention))) {
          throw new PreviewNotFoundException(preview.id());
        }
        throw new PreviewAlreadyUsedException(preview);
      }
      case EXPIRED -> {
        if (now.isAfter(preview.expiresAt().plus(retention))) {
          throw new PreviewNotFoundException(preview.id());
        }
        throw new PreviewExpiredException(preview);
      }
      case PENDING -> {
        if (preview.isExpiredAt(now)) {
          if (now.isAfter(preview.expiresAt().plus(retention))) {
            throw new PreviewNotFoundException(preview.id());
          }
          throw new PreviewExpiredException(preview);
        }
        return preview;
      }
    }
    throw new IllegalStateException("Unknown status " + preview.status());
  }

  static Instant now(Clock clock) {
    return clock.instant();
  }
}
