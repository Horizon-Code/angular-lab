package dev.horizoncode.financebff.application;

import java.util.Optional;

/** Port: stored previews and the orders placed from them. Always scoped to the owning client. */
public interface PreviewStorePort {

  StoredPreview save(String clientId, PreviewOrder.Command command);

  /** Empty when the preview does not exist <em>or belongs to another client</em>. */
  Optional<StoredPreview> find(String clientId, String previewId);

  /**
   * Records the order for a preview at most once. A second call for the same preview returns the
   * order recorded first, whatever {@code status} it is given.
   */
  PlacedOrder recordOnce(StoredPreview preview, PlaceOrder.Status status);

  record StoredPreview(String id, String clientId, PreviewOrder.Command command) {}

  record PlacedOrder(String orderId, PlaceOrder.Status status) {}
}
