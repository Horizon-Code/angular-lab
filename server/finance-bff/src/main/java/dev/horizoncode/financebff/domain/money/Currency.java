package dev.horizoncode.financebff.domain.money;

import java.util.Arrays;
import java.util.Optional;

/**
 * Currencies the lab trades in. Minor-unit quote currencies are distinct currencies: 100 GBp = 1
 * GBP. {@link #code()} is the wire code (case-sensitive: {@code GBp} is not {@code GBP}).
 */
public enum Currency {
  EUR("EUR", null, 1),
  USD("USD", null, 1),
  GBP("GBP", null, 1),
  CHF("CHF", null, 1),
  GBp("GBp", GBP, 100);

  private final String code;
  private final Currency major;
  private final int minorFactor;

  Currency(String code, Currency major, int minorFactor) {
    this.code = code;
    this.major = major;
    this.minorFactor = minorFactor;
  }

  public String code() {
    return code;
  }

  public boolean isMinor() {
    return major != null;
  }

  /** The major currency this one is quoted in (itself for a major currency). */
  public Currency major() {
    return major == null ? this : major;
  }

  /** How many units of this currency make one unit of its major currency (100 for GBp). */
  public int minorFactor() {
    return minorFactor;
  }

  public static Optional<Currency> fromCode(String code) {
    return Arrays.stream(values()).filter(c -> c.code.equals(code)).findFirst();
  }
}
