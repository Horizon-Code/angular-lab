package dev.horizoncode.financebff.infrastructure.security;

import static org.assertj.core.api.Assertions.assertThat;

import dev.horizoncode.financebff.support.TestcontainersConfiguration;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.env.Environment;

/**
 * CSRF as a browser meets it, over real HTTP (Tomcat on a random port): the page gets a readable
 * FINANCE_XSRF cookie and every change must echo it in X-FINANCE-XSRF. Sign-out is used because it
 * is a change that needs no sign-in. A context of its own: spring-security-test's csrf() helper,
 * used by the MockMvc tests, replaces the filter's token store for the whole shared context.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration.class)
class CsrfOverRealHttpTest {

  @Autowired Environment environment;

  private final HttpClient http = HttpClient.newHttpClient();

  private URI uri(String path) {
    return URI.create("http://localhost:" + environment.getProperty("local.server.port") + path);
  }

  private HttpResponse<String> signOut(String cookie, String header) throws Exception {
    HttpRequest.Builder request = HttpRequest.newBuilder(uri("/api/finance/logout")).POST(HttpRequest.BodyPublishers.noBody());
    if (cookie != null) request.header("Cookie", "FINANCE_XSRF=" + cookie);
    if (header != null) request.header("X-FINANCE-XSRF", header);
    return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }

  @Test
  void changesNeedTheTokenFromTheReadableCookieInTheHeader() throws Exception {
    HttpResponse<String> session = http.send(HttpRequest.newBuilder(uri("/api/finance/session")).build(), HttpResponse.BodyHandlers.ofString());
    String setCookie =
        session.headers().allValues("Set-Cookie").stream()
            .filter(c -> c.startsWith("FINANCE_XSRF="))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No FINANCE_XSRF cookie in " + session.headers().allValues("Set-Cookie")));
    assertThat(setCookie).as("the page must be able to read it").doesNotContainIgnoringCase("HttpOnly").contains("Path=/;");
    String token = setCookie.substring("FINANCE_XSRF=".length(), setCookie.indexOf(';'));

    HttpResponse<String> noToken = signOut(null, null);
    assertThat(noToken.statusCode()).isEqualTo(403);
    assertThat(noToken.body()).contains("/problems/forbidden");

    assertThat(signOut(token, "not-the-token").statusCode()).isEqualTo(403);
    assertThat(signOut(token, null).statusCode()).as("the cookie alone is what an attacker's site gets").isEqualTo(403);
    assertThat(signOut(token, token).statusCode()).isEqualTo(200);
  }
}
