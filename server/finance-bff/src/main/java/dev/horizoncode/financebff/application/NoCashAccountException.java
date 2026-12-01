package dev.horizoncode.financebff.application;

/** The client has no default cash account (e.g. a new client): nothing to trade from. */
public class NoCashAccountException extends RuntimeException {

  public NoCashAccountException() {
    super("The client has no cash account.");
  }
}
