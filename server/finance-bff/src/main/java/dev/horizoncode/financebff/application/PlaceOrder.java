package dev.horizoncode.financebff.application;

import org.springframework.stereotype.Service;

/**
 * Use case: place the order of a validated preview. Confirming the same preview twice never
 * creates two orders. (Phase 4 makes the preview single-use and re-validates before placing.)
 */
@Service
public class PlaceOrder {

  private final PreviewStorePort previews;

  public PlaceOrder(PreviewStorePort previews) {
    this.previews = previews;
  }

  public record Placed(String orderId, Status status) {}

  public enum Status {
    OPEN,
    EXECUTED
  }

  public Placed execute(String previewId) {
    previews.find(previewId).orElseThrow(() -> new PreviewNotFoundException(previewId));
    return new Placed(previews.placeOnce(previewId), Status.OPEN);
  }
}
