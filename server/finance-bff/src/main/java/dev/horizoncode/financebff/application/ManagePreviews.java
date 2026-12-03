package dev.horizoncode.financebff.application;

import dev.horizoncode.financebff.domain.order.PreviewPolicy;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Use cases around a stored preview: read it, find the pending one, discard it (BR-6). */
@Service
public class ManagePreviews {

  private final PreviewStorePort previews;
  private final ReferenceDataPort referenceData;
  private final CurrentClientPort currentClient;
  private final PreviewPolicy policy;
  private final Clock clock;

  public ManagePreviews(
      PreviewStorePort previews,
      ReferenceDataPort referenceData,
      CurrentClientPort currentClient,
      PreviewPolicy policy,
      Clock clock) {
    this.previews = previews;
    this.referenceData = referenceData;
    this.currentClient = currentClient;
    this.policy = policy;
    this.clock = clock;
  }

  public record View(PreviewStorePort.StoredPreview preview, String instrumentName) {}

  /** 404 unknown or not yours · 409 already used · 410 expired. */
  public View get(String previewId) {
    String clientId = currentClient.clientId();
    PreviewStorePort.StoredPreview preview =
        previews.find(clientId, previewId).orElseThrow(() -> new PreviewNotFoundException(previewId));
    return view(clientId, PreviewAccess.usable(preview, clock.instant(), policy.retention()));
  }

  public Optional<View> pending() {
    String clientId = currentClient.clientId();
    return previews.pending(clientId, clock.instant()).map(p -> view(clientId, p));
  }

  /** Discarding an expired preview is fine (204); a used one is a 409; someone else's a 404. */
  @Transactional
  public void discard(String previewId) {
    String clientId = currentClient.clientId();
    Instant now = clock.instant();
    PreviewStorePort.StoredPreview preview =
        previews.lockForConfirmation(clientId, previewId).orElseThrow(() -> new PreviewNotFoundException(previewId));
    try {
      PreviewAccess.usable(preview, now, policy.retention());
    } catch (PreviewExpiredException expired) {
      // already gone for the client: deleting it is idempotent
    }
    previews.markDiscarded(clientId, previewId, now);
  }

  private View view(String clientId, PreviewStorePort.StoredPreview preview) {
    String name =
        referenceData.instrument(clientId, preview.command().symbol()).map(i -> i.name()).orElse(preview.command().symbol());
    return new View(preview, name);
  }
}
