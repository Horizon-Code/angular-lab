package dev.horizoncode.financebff.application;

/** The preview needs the document accepted and the confirmation did not accept it. */
public class ConsentRequiredException extends RuntimeException {

  public ConsentRequiredException() {
    super("The document must be accepted before confirming.");
  }
}
