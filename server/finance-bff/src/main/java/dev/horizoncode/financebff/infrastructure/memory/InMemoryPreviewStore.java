package dev.horizoncode.financebff.infrastructure.memory;

import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.PreviewStorePort;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.stereotype.Component;

/** Previews and placed orders in memory. Replaced by PostgreSQL in phase 3. */
@Component
class InMemoryPreviewStore implements PreviewStorePort {

  private final Map<String, StoredPreview> previews = new ConcurrentHashMap<>();
  private final Map<String, String> orderByPreview = new ConcurrentHashMap<>();
  private final AtomicLong orderSequence = new AtomicLong();

  @Override
  public StoredPreview save(PreviewOrder.Command command) {
    // Opaque and unguessable: it travels in the URL, so it must reveal nothing.
    String id = "pv_" + UUID.randomUUID().toString().replace("-", "");
    StoredPreview stored = new StoredPreview(id, command);
    previews.put(id, stored);
    return stored;
  }

  @Override
  public Optional<StoredPreview> find(String previewId) {
    return Optional.ofNullable(previews.get(previewId));
  }

  @Override
  public String placeOnce(String previewId) {
    // computeIfAbsent is atomic per key: a double click places one order.
    return orderByPreview.computeIfAbsent(
        previewId, id -> "ORD-%06d".formatted(orderSequence.incrementAndGet()));
  }
}
