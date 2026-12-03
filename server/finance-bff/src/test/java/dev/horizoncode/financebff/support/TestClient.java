package dev.horizoncode.financebff.support;

import dev.horizoncode.financebff.application.CurrentClientPort;

/**
 * Who the current client is, per test thread. Defaults to the demo client; a test can switch to
 * its own client (with its own cash and positions) or to "another client" to test ownership.
 */
public class TestClient implements CurrentClientPort {

  private static final ThreadLocal<String> CURRENT = ThreadLocal.withInitial(() -> "demo-client");

  public static void use(String clientId) {
    CURRENT.set(clientId);
  }

  public static void reset() {
    CURRENT.remove();
  }

  @Override
  public String clientId() {
    return CURRENT.get();
  }
}
