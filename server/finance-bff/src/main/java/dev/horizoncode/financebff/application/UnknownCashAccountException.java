package dev.horizoncode.financebff.application;

public class UnknownCashAccountException extends RuntimeException {

  public UnknownCashAccountException(String id) {
    super("Unknown cash account: " + id);
  }
}
