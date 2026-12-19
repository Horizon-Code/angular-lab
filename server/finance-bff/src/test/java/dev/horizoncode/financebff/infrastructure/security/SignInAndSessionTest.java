package dev.horizoncode.financebff.infrastructure.security;

import static dev.horizoncode.financebff.support.TestData.confirm;
import static dev.horizoncode.financebff.support.TestData.draft;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.anonymous;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import dev.horizoncode.financebff.support.IntegrationTest;
import dev.horizoncode.financebff.support.MutableClock;
import dev.horizoncode.financebff.support.TestClient;
import dev.horizoncode.financebff.support.TestData;
import dev.horizoncode.financebff.support.TestLogin;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * Plan phase 5: without a session nothing can be seen or created; a user never reads another user's
 * preview; changes need the CSRF token; sign-in uses the code flow with PKCE and comes back only to a
 * path of this origin; the finance session cookie is HttpOnly, Secure, SameSite=Lax and scoped to
 * /api/finance; a preview never outlives the session. The client is resolved for real here
 * (signed-in identity → client_login), not by the test.
 */
@IntegrationTest
class SignInAndSessionTest {

  private static final String API = "/api/finance";
  private static final String PREVIEWS = API + "/orders/previews";

  @Autowired MockMvc mvc;
  @Autowired WebApplicationContext context;
  @Autowired JdbcClient jdbc;
  @Autowired MutableClock clock;

  @BeforeEach
  void resolveClientsFromTheSession() {
    clock.reset();
    TestClient.useSession();
  }

  @AfterEach
  void reset() {
    TestClient.reset();
    clock.reset();
  }

  /** A fresh bank client with its own cash, linked to a fresh identity at the provider. */
  private RequestPostProcessor newSignedInClient(String cash) {
    TestData.Client client = TestData.newClient(jdbc, cash);
    String subject = UUID.randomUUID().toString();
    jdbc.sql("INSERT INTO client_login (issuer, subject, client_id) VALUES (:i, :s, :c)")
        .param("i", TestLogin.ISSUER)
        .param("s", subject)
        .param("c", client.id())
        .update();
    lastAccount = client.cashAccountId();
    return TestLogin.as(subject, "user-" + subject.substring(0, 8), "Test User");
  }

  private String lastAccount;

  /** The raw Set-Cookie header for {@code name}: what the browser receives, attributes included. */
  private static String setCookie(MvcResult result, String name) {
    return result.getResponse().getHeaders("Set-Cookie").stream()
        .filter(h -> h.startsWith(name + "="))
        .findFirst()
        .orElseThrow(() -> new AssertionError("No " + name + " cookie in " + result.getResponse().getHeaders("Set-Cookie")));
  }

  private static String cookieValue(String setCookie) {
    return setCookie.substring(setCookie.indexOf('=') + 1, setCookie.indexOf(';'));
  }

  private String createPreview(RequestPostProcessor user) throws Exception {
    String body =
        mvc.perform(
                post(PREVIEWS).with(user).contentType(MediaType.APPLICATION_JSON).content(draft("VWCE", "buy", "market", "1", null, lastAccount)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.previewId").exists())
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(body, "$.previewId");
  }

  // ── Without a session, nothing ──

  @ParameterizedTest
  @ValueSource(strings = {"/instruments", "/cash-account", "/rates", "/orders/previews/pending", "/orders/previews/pv_abc"})
  void readsNeedASession(String path) throws Exception {
    mvc.perform(get(API + path).with(anonymous()))
        .andExpect(status().isUnauthorized())
        .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
        .andExpect(jsonPath("$.type").value("/problems/unauthenticated"));
  }

  @Test
  void changesNeedASession() throws Exception {
    mvc.perform(
            post(PREVIEWS).with(anonymous()).contentType(MediaType.APPLICATION_JSON).content(draft("VWCE", "buy", "market", "1", null, "cash-eur-1")))
        .andExpect(status().isUnauthorized());
    mvc.perform(post(API + "/orders").with(anonymous()).contentType(MediaType.APPLICATION_JSON).content(confirm("pv_abc", false)))
        .andExpect(status().isUnauthorized());
    mvc.perform(delete(PREVIEWS + "/pv_abc").with(anonymous())).andExpect(status().isUnauthorized());
  }

  @Test
  void healthContractAndSessionArePublic() throws Exception {
    mvc.perform(get(API + "/health").with(anonymous())).andExpect(status().isOk());
    mvc.perform(get(API + "/openapi.json").with(anonymous())).andExpect(status().isOk());
    mvc.perform(get(API + "/session").with(anonymous()))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(false))
        .andExpect(jsonPath("$.user").doesNotExist());
  }

  // ── Who is signed in, and whose data they see ──

  @Test
  void theSessionSaysWhoIsSignedIn() throws Exception {
    mvc.perform(get(API + "/session"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.authenticated").value(true))
        .andExpect(jsonPath("$.user.name").value("Ana Demo"))
        .andExpect(jsonPath("$.user.username").value("ana"));
  }

  @Test
  void eachDemoUserSeesTheirOwnClient() throws Exception {
    mvc.perform(get(API + "/cash-account").with(TestLogin.ana())).andExpect(jsonPath("$.id").value("cash-eur-1"));
    mvc.perform(get(API + "/cash-account").with(TestLogin.ben())).andExpect(jsonPath("$.id").value("cash-eur-2"));
  }

  @Test
  void anIdentityWithNoBankClientSeesNothing() throws Exception {
    mvc.perform(get(API + "/instruments").with(TestLogin.as(UUID.randomUUID().toString(), "stranger", "Stranger")))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.type").value("/problems/no-client-profile"));
  }

  @Test
  void aUserNeverReadsUsesOrDiscardsAnotherUsersPreview() throws Exception {
    RequestPostProcessor owner = newSignedInClient("5000");
    String id = createPreview(owner);
    RequestPostProcessor other = newSignedInClient("5000");

    mvc.perform(get(PREVIEWS + "/" + id).with(other)).andExpect(status().isNotFound());
    mvc.perform(get(PREVIEWS + "/pending").with(other)).andExpect(status().isNoContent());
    mvc.perform(post(API + "/orders").with(other).contentType(MediaType.APPLICATION_JSON).content(confirm(id, false)))
        .andExpect(status().isNotFound());
    mvc.perform(delete(PREVIEWS + "/" + id).with(other)).andExpect(status().isNotFound());

    // …and the owner still has it, untouched.
    mvc.perform(get(PREVIEWS + "/" + id).with(owner)).andExpect(status().isOk()).andExpect(jsonPath("$.previewId").value(id));
  }

  // ── CSRF ──

  @Test
  void changesNeedTheCsrfTokenFromTheCookie() throws Exception {
    // A MockMvc without the test defaults: no CSRF token unless the request carries the real one.
    MockMvc browser = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    RequestPostProcessor user = newSignedInClient("5000");
    String body = draft("VWCE", "buy", "market", "1", null, lastAccount);

    browser.perform(post(PREVIEWS).with(user).contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.type").value("/problems/forbidden"));

    String setCookie = setCookie(browser.perform(get(API + "/session")).andReturn(), "FINANCE_XSRF");
    assertThat(setCookie).as("the page must read it").doesNotContainIgnoringCase("HttpOnly").contains("Path=/;");
    Cookie xsrf = new Cookie("FINANCE_XSRF", cookieValue(setCookie));

    browser.perform(post(PREVIEWS).with(user).cookie(xsrf).header("X-FINANCE-XSRF", "not-the-token").contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isForbidden());
    browser.perform(post(PREVIEWS).with(user).cookie(xsrf).header("X-FINANCE-XSRF", xsrf.getValue()).contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isOk());
  }

  // ── Signing in and out ──

  @Test
  void signInStartsTheCodeFlowWithPkceInASecureFinanceOnlyCookie() throws Exception {
    MvcResult start =
        mvc.perform(get(API + "/login").param("returnTo", "/finance/banking").with(anonymous()))
            .andExpect(status().isFound())
            .andExpect(header().string("Location", API + "/oauth2/authorization/lab-idp"))
            .andReturn();
    String setCookie = setCookie(start, "FINANCE_SESSION");
    assertThat(setCookie).contains("Path=/api/finance").contains("HttpOnly").contains("Secure").containsIgnoringCase("SameSite=Lax");
    Cookie session = new Cookie("FINANCE_SESSION", cookieValue(setCookie));

    String toProvider =
        mvc.perform(get(API + "/oauth2/authorization/lab-idp").cookie(session).with(anonymous()))
            .andExpect(status().isFound())
            .andReturn()
            .getResponse()
            .getHeader("Location");
    assertThat(toProvider)
        .startsWith("http://localhost:8180/realms/lab/protocol/openid-connect/auth?")
        .contains("response_type=code")
        .contains("client_id=finance-bff")
        .contains("code_challenge=")
        .contains("code_challenge_method=S256")
        .contains("state=")
        .contains("nonce=")
        .contains("lab-idp");
  }

  @Test
  void signingInWhenAlreadySignedInGoesStraightBack() throws Exception {
    mvc.perform(get(API + "/login").param("returnTo", "/finance")).andExpect(status().isFound()).andExpect(header().string("Location", "/finance"));
    mvc.perform(get(API + "/login").param("returnTo", "https://evil.example/")).andExpect(header().string("Location", "/"));
  }

  @Test
  void signOutEndsTheSessionAtTheProviderToo() throws Exception {
    mvc.perform(post(API + "/logout"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.logoutUrl").value(org.hamcrest.Matchers.startsWith("http://localhost:8180/realms/lab/protocol/openid-connect/logout?")))
        .andExpect(jsonPath("$.logoutUrl").value(org.hamcrest.Matchers.containsString("id_token_hint=")))
        .andExpect(jsonPath("$.logoutUrl").value(org.hamcrest.Matchers.containsString("post_logout_redirect_uri=http://localhost/")));
    mvc.perform(post(API + "/logout").with(anonymous())).andExpect(status().isOk()).andExpect(jsonPath("$.logoutUrl").doesNotExist());
  }

  // ── A preview never outlives the session ──

  @Test
  void aPreviewExpiresWhenTheSessionEndsIfThatComesFirst() throws Exception {
    Instant t0 = Instant.parse("2026-12-19T10:00:00Z");
    clock.fixAt(t0);
    TestData.Client client = TestData.newClient(jdbc, "5000");
    TestClient.use(client.id());

    TestClient.sessionEndsAt(t0.plusSeconds(60));
    mvc.perform(post(PREVIEWS).contentType(MediaType.APPLICATION_JSON).content(draft("VWCE", "buy", "market", "1", null, client.cashAccountId())))
        .andExpect(jsonPath("$.expiresAt").value("2026-12-19T10:01:00Z"));

    TestClient.sessionEndsAt(t0.plusSeconds(3600));
    mvc.perform(post(PREVIEWS).contentType(MediaType.APPLICATION_JSON).content(draft("VWCE", "buy", "market", "1", null, client.cashAccountId())))
        .andExpect(jsonPath("$.expiresAt").value("2026-12-19T10:03:00Z"));
  }
}
