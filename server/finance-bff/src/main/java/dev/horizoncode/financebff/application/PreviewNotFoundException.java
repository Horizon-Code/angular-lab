package dev.horizoncode.financebff.application;

/** Unknown, someone else's, discarded or replaced: one answer for all, so nobody can probe (BR-3). */
public class PreviewNotFoundException extends RuntimeException {

  public PreviewNotFoundException(String previewId) {
    super("No such preview: " + previewId);
  }
}
