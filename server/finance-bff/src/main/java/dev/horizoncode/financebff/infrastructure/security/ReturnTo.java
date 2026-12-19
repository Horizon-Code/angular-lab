package dev.horizoncode.financebff.infrastructure.security;

import java.net.URI;
import java.net.URISyntaxException;

/**
 * Where to send the user after signing in. Only a path on this same origin: anything else (another
 * host, "//host", a backslash trick, control characters) becomes "/". Prevents an open redirect.
 */
final class ReturnTo {

  static final String HOME = "/";
  private static final int MAX_LENGTH = 2048;

  private ReturnTo() {}

  static String safe(String requested) {
    if (requested == null
        || requested.isEmpty()
        || requested.length() > MAX_LENGTH
        || requested.charAt(0) != '/'
        || requested.startsWith("//")
        || requested.startsWith(FinanceSecurity.BASE)
        || requested.chars().anyMatch(c -> c <= 0x20 || c == 0x7f || c == '\\')) {
      return HOME;
    }
    try {
      URI uri = new URI(requested);
      return uri.isAbsolute() || uri.getRawAuthority() != null ? HOME : requested;
    } catch (URISyntaxException e) {
      return HOME;
    }
  }
}
