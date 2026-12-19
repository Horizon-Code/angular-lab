package dev.horizoncode.financebff.support;

import dev.horizoncode.financebff.application.CurrentClientPort;
import java.time.Instant;
import java.util.Optional;

/**
 * Who the current client is, per test thread. Defaults to the demo client so tests can call use cases
 * directly; a test can switch to its own client (with its own cash and positions), or to
 * {@link #useSession()} to go through the real resolution (signed-in identity → client_login).
 */
public class TestClient implements CurrentClientPort {

  private static final String SESSION = "\u0000session";
  private static final ThreadLocal<String> CURRENT = ThreadLocal.withInitial(() -> "demo-client");
  private static final ThreadLocal<Instant> SESSION_ENDS_AT = new ThreadLocal<>();

  /** For tests over real HTTP, where requests run on the server's threads, not the test's. */
  private static volatile boolean sessionOnEveryThread;

  private final CurrentClientPort session;

  public TestClient(CurrentClientPort session) {
    this.session = session;
  }

  public static void use(String clientId) {
    CURRENT.set(clientId);
  }

  /** Resolve the client from the signed-in user of the request, as in production. */
  public static void useSession() {
    CURRENT.set(SESSION);
  }

  /** Real resolution on every thread (Tomcat's included) until {@link #reset()}. */
  public static void useSessionOnEveryThread() {
    sessionOnEveryThread = true;
  }

  /** Pretend the current session ends at this instant. */
  public static void sessionEndsAt(Instant end) {
    SESSION_ENDS_AT.set(end);
  }

  public static void reset() {
    sessionOnEveryThread = false;
    CURRENT.remove();
    SESSION_ENDS_AT.remove();
  }

  @Override
  public String clientId() {
    String current = CURRENT.get();
    return sessionOnEveryThread || SESSION.equals(current) ? session.clientId() : current;
  }

  @Override
  public Optional<Instant> sessionEndsAt() {
    Instant end = SESSION_ENDS_AT.get();
    if (end != null) {
      return Optional.of(end);
    }
    return sessionOnEveryThread || SESSION.equals(CURRENT.get()) ? session.sessionEndsAt() : Optional.empty();
  }
}
