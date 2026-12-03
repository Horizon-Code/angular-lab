package dev.horizoncode.financebff.application;

/** The preview was already confirmed (placed or rejected): the body replays that first decision. */
public class PreviewAlreadyUsedException extends RuntimeException {

  private final PreviewStorePort.StoredPreview preview;

  public PreviewAlreadyUsedException(PreviewStorePort.StoredPreview preview) {
    super("Preview already used: " + preview.id());
    this.preview = preview;
  }

  public PreviewStorePort.StoredPreview preview() {
    return preview;
  }
}
