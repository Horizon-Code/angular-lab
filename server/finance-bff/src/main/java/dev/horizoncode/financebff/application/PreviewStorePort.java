package dev.horizoncode.financebff.application;

import java.util.Optional;

/** Port: where previews and the orders placed from them are kept. */
public interface PreviewStorePort {

  StoredPreview save(PreviewOrder.Command command);

  Optional<StoredPreview> find(String previewId);

  /**
   * Places the order for a preview at most once: the same preview always returns the same order id.
   */
  String placeOnce(String previewId);

  record StoredPreview(String id, PreviewOrder.Command command) {}
}
