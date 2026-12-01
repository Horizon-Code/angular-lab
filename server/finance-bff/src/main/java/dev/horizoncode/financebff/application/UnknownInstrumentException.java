package dev.horizoncode.financebff.application;

/** The request names an instrument that does not exist: a malformed request, not a rejection. */
public class UnknownInstrumentException extends RuntimeException {

  public UnknownInstrumentException(String symbol) {
    super("Unknown instrument: " + symbol);
  }
}
