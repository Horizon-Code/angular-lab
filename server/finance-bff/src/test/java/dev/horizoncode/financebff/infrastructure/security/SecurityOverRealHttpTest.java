package dev.horizoncode.financebff.infrastructure.security;

import static dev.horizoncode.financebff.support.TestData.confirm;
import static dev.horizoncode.financebff.support.TestData.draft;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import dev.horizoncode.financebff.support.MutableClock;
import dev.horizoncode.financebff.support.TestClient;
import dev.horizoncode.financebff.support.TestData;
import dev.horizoncode.financebff.support.TestLogin;
import dev.horizoncode.financebff.support.TestcontainersConfiguration;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;

/**
 * Security as a browser meets it, over real HTTP (Tomcat on a random port) and with real sessions in
 * PostgreSQL: no MockMvc shortcuts. A context of its own: spring-security-test's csrf() helper, used
 * by the MockMvc tests, replaces the CSRF filter's token store for the whole shared context.
 *
 * <ul>
 *   <li>CSRF: the page gets a readable FINANCE_XSRF cookie and every change (sign-out and the
 *       business endpoints) must echo it in X-FINANCE-XSRF. The CSRF check runs before the sign-in
 *       check, so it is visible without a session: no token → 403, token → 401.
 *   <li>Lifetime: a real signed-in session (security context and sign-in time stored as the login
 *       success handler stores them) ends 8 h after sign-in, and a preview created near the end
 *       expires with the session, not 3 minutes later.
 * </ul>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration.class)
class SecurityOverRealHttpTest {

  private static final String API = "/api/finance";

  @Autowired Environment environment;
  @Autowired MutableClock clock;
  @Autowired JdbcClient jdbc;
  @SuppressWarnings("rawtypes")
  @Autowired SessionRepository sessions;

  private final HttpClient http = HttpClient.newHttpClient();

  @BeforeEach
  void resolveClientsFromTheSession() {
    TestClient.useSessionOnEveryThread();
  }

  @AfterEach
  void reset() {
    clock.reset();
    TestClient.reset();
  }

  private URI uri(String path) {
    return URI.create("http://localhost:" + environment.getProperty("local.server.port") + path);
  }

  private HttpResponse<String> send(String method, String path, String body, Map<String, String> headers) throws Exception {
    HttpRequest.Builder request =
        HttpRequest.newBuilder(uri(path))
            .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
    if (body != null) request.header("Content-Type", "application/json");
    headers.forEach(request::header);
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }

  /** A fresh FINANCE_XSRF token, as the page gets it from any read. */
  private String csrfToken() throws Exception {
    HttpResponse<String> session = send("GET", API + "/session", null, Map.of());
    String setCookie =
        session.headers().allValues("Set-Cookie").stream()
            .filter(c -> c.startsWith("FINANCE_XSRF="))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No FINANCE_XSRF cookie in " + session.headers().allValues("Set-Cookie")));
    assertThat(setCookie).as("the page must be able to read it").doesNotContainIgnoringCase("HttpOnly").contains("Path=/;");
    return setCookie.substring("FINANCE_XSRF=".length(), setCookie.indexOf(';'));
  }

  // ── CSRF ──

  @Test
  void signOutNeedsTheTokenFromTheReadableCookieInTheHeader() throws Exception {
    String token = csrfToken();

    HttpResponse<String> noToken = send("POST", API + "/logout", null, Map.of());
    assertThat(noToken.statusCode()).isEqualTo(403);
    assertThat(noToken.body()).contains("/problems/forbidden");
    assertThat(send("POST", API + "/logout", null, Map.of("Cookie", "FINANCE_XSRF=" + token, "X-FINANCE-XSRF", "not-the-token")).statusCode())
        .isEqualTo(403);
    assertThat(send("POST", API + "/logout", null, Map.of("Cookie", "FINANCE_XSRF=" + token)).statusCode())
        .as("the cookie alone is what an attacker's site gets")
        .isEqualTo(403);
    assertThat(send("POST", API + "/logout", null, Map.of("Cookie", "FINANCE_XSRF=" + token, "X-FINANCE-XSRF", token)).statusCode())
        .isEqualTo(200);
  }

  @Test
  void everyBusinessChangeNeedsTheToken() throws Exception {
    String token = csrfToken();
    record Change(String method, String path, String body) {}
    List<Change> changes =
        List.of(
            new Change("POST", API + "/orders/previews", draft("VWCE", "buy", "market", "1", null, "cash-eur-1")),
            new Change("POST", API + "/orders", confirm("pv_abc", false)),
            new Change("DELETE", API + "/orders/previews/pv_abc", null));

    for (Change change : changes) {
      HttpResponse<String> withoutToken = send(change.method(), change.path(), change.body(), Map.of());
      assertThat(withoutToken.statusCode()).as(change.method() + " " + change.path() + " without the token").isEqualTo(403);
      assertThat(withoutToken.body()).contains("/problems/forbidden");

      HttpResponse<String> withToken =
          send(change.method(), change.path(), change.body(), Map.of("Cookie", "FINANCE_XSRF=" + token, "X-FINANCE-XSRF", token));
      assertThat(withToken.statusCode()).as(change.method() + " " + change.path() + " with the token, no session").isEqualTo(401);
      assertThat(withToken.body()).contains("/problems/unauthenticated");
    }
  }

  // ── Session lifetime, with a real session ──

  /** A session stored the way a successful sign-in stores it, for a fresh client; returns the cookie value. */
  @SuppressWarnings("unchecked")
  private String signedInSession(Instant signedInAt, String clientId) {
    String subject = UUID.randomUUID().toString();
    jdbc.sql("INSERT INTO client_login (issuer, subject, client_id) VALUES (:i, :s, :c)")
        .param("i", TestLogin.ISSUER)
        .param("s", subject)
        .param("c", clientId)
        .update();
    OidcIdToken idToken =
        OidcIdToken.withTokenValue("id-token")
            .issuer(TestLogin.ISSUER)
            .subject(subject)
            .claim("preferred_username", "lifetime")
            .claim("name", "Lifetime Test")
            .issuedAt(signedInAt)
            .expiresAt(signedInAt.plus(Duration.ofMinutes(5)))
            .build();
    DefaultOidcUser user = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), idToken);
    Session session = (Session) sessions.createSession();
    session.setAttribute("SPRING_SECURITY_CONTEXT", new SecurityContextImpl(new OAuth2AuthenticationToken(user, user.getAuthorities(), FinanceSecurity.REGISTRATION_ID)));
    session.setAttribute(FinanceSecurity.AUTHENTICATED_AT, signedInAt);
    sessions.save(session);
    return Base64.getEncoder().encodeToString(session.getId().getBytes(StandardCharsets.UTF_8));
  }

  @Test
  void aSessionEndsEightHoursAfterSignInAndAPreviewNeverOutlivesIt() throws Exception {
    Instant now = Instant.parse("2026-12-19T18:00:00Z");
    Instant signedInAt = now.minus(Duration.ofHours(8)).plusSeconds(60); // one minute left
    Instant sessionEnd = signedInAt.plus(Duration.ofHours(8));
    clock.fixAt(now);
    TestData.Client client = TestData.newClient(jdbc, "5000");
    String cookie = "FINANCE_SESSION=" + signedInSession(signedInAt, client.id());
    String token = csrfToken();
    Map<String, String> browser = Map.of("Cookie", cookie + "; FINANCE_XSRF=" + token, "X-FINANCE-XSRF", token);

    HttpResponse<String> session = send("GET", API + "/session", null, browser);
    assertThat(JsonPath.<Boolean>read(session.body(), "$.authenticated")).isTrue();
    assertThat(JsonPath.<String>read(session.body(), "$.expiresAt")).isEqualTo(sessionEnd.toString());

    // A market preview would live 3 minutes; the session has one left.
    HttpResponse<String> preview = send("POST", API + "/orders/previews", draft("VWCE", "buy", "market", "1", null, client.cashAccountId()), browser);
    assertThat(preview.statusCode()).as(preview.body()).isEqualTo(200);
    assertThat(JsonPath.<String>read(preview.body(), "$.expiresAt")).isEqualTo(sessionEnd.toString());

    // At the limit, however active the user has been, the session is over.
    clock.fixAt(sessionEnd);
    HttpResponse<String> afterLimit = send("GET", API + "/instruments", null, browser);
    assertThat(afterLimit.statusCode()).isEqualTo(401);
    assertThat(afterLimit.body()).contains("/problems/unauthenticated");
    assertThat(JsonPath.<Boolean>read(send("GET", API + "/session", null, browser).body(), "$.authenticated")).isFalse();
  }

  @Test
  @SuppressWarnings("unchecked")
  void aSignedInSessionWithoutASignInTimeIsNotTrusted() throws Exception {
    TestData.Client client = TestData.newClient(jdbc, "5000");
    String id = signedInSession(Instant.now(), client.id());
    Session stored = (Session) sessions.findById(new String(Base64.getDecoder().decode(id), StandardCharsets.UTF_8));
    stored.removeAttribute(FinanceSecurity.AUTHENTICATED_AT);
    sessions.save(stored);

    HttpResponse<String> call = send("GET", API + "/instruments", null, Map.of("Cookie", "FINANCE_SESSION=" + id));
    assertThat(call.statusCode()).isEqualTo(401);
  }
}
