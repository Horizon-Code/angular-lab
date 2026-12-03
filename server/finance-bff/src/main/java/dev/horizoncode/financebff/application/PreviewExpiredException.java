package dev.horizoncode.financebff.application;

/** The preview expired; the owner gets the draft back so the ticket can be refilled. */
public class PreviewExpiredException extends RuntimeException {

  private final PreviewStorePort.StoredPreview preview;

  public PreviewExpiredException(PreviewStorePort.StoredPreview preview) {
    super("Preview expired: " + preview.id());
    this.preview = preview;
  }

  public PreviewStorePort.StoredPreview preview() {
    return preview;
  }
}
