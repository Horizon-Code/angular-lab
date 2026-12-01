package dev.horizoncode.financebff.domain.money;

/** No rate between two currencies. Failing loudly beats comparing raw numbers. */
public class CurrencyConversionException extends RuntimeException {

  public CurrencyConversionException(Currency from, Currency to) {
    super("No exchange rate from " + from.code() + " to " + to.code());
  }
}
