package dev.horizoncode.financebff.application;

/** The user signed in, but no bank client is linked to their identity: they can see nothing (403). */
public class NoClientProfileException extends RuntimeException {

  public NoClientProfileException() {
    super("Your sign-in is not linked to a banking client.");
  }
}
