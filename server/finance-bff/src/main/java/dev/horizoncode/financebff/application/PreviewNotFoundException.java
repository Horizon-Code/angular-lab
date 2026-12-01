package dev.horizoncode.financebff.application;

public class PreviewNotFoundException extends RuntimeException {

  public PreviewNotFoundException(String previewId) {
    super("Unknown preview: " + previewId);
  }
}
