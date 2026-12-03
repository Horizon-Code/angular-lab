package dev.horizoncode.financebff.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import dev.horizoncode.financebff.support.IntegrationTest;
import dev.horizoncode.financebff.support.TestClient;
import dev.horizoncode.financebff.support.TestData;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.jdbc.core.simple.JdbcClient;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * The scenarios the old in-browser mock API offered, now provoked on the real server with the
 * {@code faults} profile and the {@code X-Lab-Scenario} header. (A network error can't be produced
 * by a server; the frontend tests cover it with Angular's HTTP testing controller. The old mock's
 * "404 for routes outside the contract" is a 405 on a real server: see FinanceContractEndpointsTest.)
 */
@IntegrationTest
@ActiveProfiles("faults")
@TestPropertySource(properties = {"lab.faults.slow-delay=300ms", "lab.faults.no-response-delay=300ms"})
class FaultInjectionTest {

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;

  private TestData.Client client;

  /** Each test has its own client, so confirmed orders never eat another test's cash. */
  @BeforeEach
  void ownClient() {
    client = TestData.newClient(jdbc, "100000");
    TestClient.use(client.id());
  }

  @AfterEach
  void resetClient() {
    TestClient.reset();
  }

  private static MockHttpServletRequestBuilder withScenario(MockHttpServletRequestBuilder request, String scenario) {
    return request.header("X-Lab-Scenario", scenario);
  }

  private MockHttpServletRequestBuilder preview() {
    return post("/api/finance/orders/previews").contentType(MediaType.APPLICATION_JSON)
        .content(TestData.draft("ACME", "buy", "market", "10", null, client.cashAccountId()));
  }

  @Test
  void accepted_serves_instruments_cash_account_and_rates() throws Exception {
    mvc.perform(withScenario(get("/api/finance/instruments"), "accepted")).andExpect(jsonPath("$[0].symbol").value("VWCE"));
    mvc.perform(withScenario(get("/api/finance/cash-account"), "accepted")).andExpect(jsonPath("$.available.currency").value("EUR"));
    mvc.perform(withScenario(get("/api/finance/rates"), "accepted")).andExpect(jsonPath("$['USD->EUR']").value(0.92));
  }

  @Test
  void empty_returns_no_instruments() throws Exception {
    mvc.perform(withScenario(get("/api/finance/instruments"), "empty"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(0));
  }

  @ParameterizedTest
  @ValueSource(strings = {"/api/finance/instruments", "/api/finance/cash-account", "/api/finance/rates"})
  void server_error_answers_500_problem_details_to_every_read(String path) throws Exception {
    mvc.perform(withScenario(get(path), "server-error"))
        .andExpect(status().isInternalServerError())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void slow_answers_late_but_answers() throws Exception {
    long start = System.nanoTime();
    mvc.perform(withScenario(get("/api/finance/rates"), "slow")).andExpect(status().isOk());
    assertThat((System.nanoTime() - start) / 1_000_000).isGreaterThanOrEqualTo(300);
  }

  @ParameterizedTest
  @ValueSource(strings = {"insufficient-funds", "market-closed", "invalid-price", "position-exceeded"})
  void each_rejection_scenario_rejects_the_preview_with_its_reason(String reason) throws Exception {
    mvc.perform(withScenario(preview(), "rejected:" + reason))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.outcome").value("rejected"))
        .andExpect(jsonPath("$.reason").value(reason));
  }

  @Test
  void consent_is_asked_only_in_the_requires_consent_scenario() throws Exception {
    mvc.perform(withScenario(preview(), "requires-consent")).andExpect(jsonPath("$.consentRequired").value(true));
    mvc.perform(withScenario(preview(), "accepted")).andExpect(jsonPath("$.consentRequired").value(false));
  }

  @Test
  void server_error_also_fails_commands() throws Exception {
    mvc.perform(withScenario(preview(), "server-error")).andExpect(status().isInternalServerError());
  }

  @Test
  void without_the_header_the_profile_behaves_like_accepted() throws Exception {
    mvc.perform(preview()).andExpect(jsonPath("$.outcome").value("ok"));
  }

  @Test
  void an_unknown_scenario_falls_back_to_accepted() throws Exception {
    mvc.perform(withScenario(preview(), "typo")).andExpect(jsonPath("$.outcome").value("ok"));
  }

  @Test
  void health_and_the_contract_are_never_faulted() throws Exception {
    mvc.perform(withScenario(get("/api/finance/health"), "server-error")).andExpect(status().isOk());
    mvc.perform(withScenario(get("/api/finance/openapi.json"), "server-error")).andExpect(status().isOk());
  }

  // ── Slice 2 scenarios (spec banking-review-server-preview, "New server scenarios") ──

  private String previewId(String scenario) throws Exception {
    MockHttpServletRequestBuilder request = preview();
    if (scenario != null) {
      request = withScenario(request, scenario);
    }
    return JsonPath.read(mvc.perform(request).andReturn().getResponse().getContentAsString(), "$.previewId");
  }

  private MockHttpServletRequestBuilder confirmation(String previewId, boolean consent) {
    return post("/api/finance/orders").contentType(MediaType.APPLICATION_JSON)
        .content("{\"previewId\": \"%s\", \"consentAccepted\": %s}".formatted(previewId, consent));
  }

  @Test
  void a_required_consent_must_be_accepted_and_refusing_it_keeps_the_preview_usable() throws Exception {
    String id = previewId("requires-consent");
    mvc.perform(confirmation(id, false))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.type").value("/problems/invalid-draft"))
        .andExpect(jsonPath("$.issues[0]").value("consent-required"));
    mvc.perform(confirmation(id, true)).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @ParameterizedTest
  @ValueSource(strings = {"insufficient-funds", "market-closed", "invalid-price", "position-exceeded", "price-changed"})
  void confirm_time_rejections_use_the_preview_and_never_place(String reason) throws Exception {
    String id = previewId(null);
    mvc.perform(withScenario(confirmation(id, false), "confirm-rejected:" + reason))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.outcome").value("rejected"))
        .andExpect(jsonPath("$.reason").value(reason));
    mvc.perform(confirmation(id, false)).andExpect(status().isConflict()).andExpect(jsonPath("$.reason").value(reason));
  }

  @Test
  void preview_expired_answers_410_and_nothing_is_pending() throws Exception {
    String id = previewId(null);
    mvc.perform(withScenario(get("/api/finance/orders/previews/" + id), "preview-expired"))
        .andExpect(status().isGone()).andExpect(jsonPath("$.draft.symbol").value("ACME"));
    mvc.perform(withScenario(confirmation(id, false), "preview-expired")).andExpect(status().isGone());
    mvc.perform(withScenario(get("/api/finance/orders/previews/pending"), "preview-expired")).andExpect(status().isNoContent());
  }

  @Test
  void preview_not_found_answers_404_to_read_discard_and_confirm() throws Exception {
    String id = previewId(null);
    mvc.perform(withScenario(get("/api/finance/orders/previews/" + id), "preview-not-found")).andExpect(status().isNotFound());
    mvc.perform(withScenario(delete("/api/finance/orders/previews/" + id), "preview-not-found")).andExpect(status().isNotFound());
    mvc.perform(withScenario(confirmation(id, false), "preview-not-found")).andExpect(status().isNotFound());
  }

  @Test
  void place_server_error_fails_the_first_confirmation_only_without_placing() throws Exception {
    String id = previewId(null);
    mvc.perform(withScenario(confirmation(id, false), "place-server-error")).andExpect(status().isInternalServerError());
    mvc.perform(withScenario(confirmation(id, false), "place-server-error")).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Test
  void place_error_after_placing_loses_the_answer_and_the_retry_learns_the_order() throws Exception {
    String id = previewId(null);
    mvc.perform(withScenario(confirmation(id, false), "place-error-after-placing")).andExpect(status().isInternalServerError());
    mvc.perform(withScenario(confirmation(id, false), "place-error-after-placing"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.orderId").exists())
        .andExpect(jsonPath("$.orderStatus").value("open"));
  }

  @Test
  void place_no_response_answers_late_without_placing() throws Exception {
    String id = previewId(null);
    long start = System.nanoTime();
    mvc.perform(withScenario(confirmation(id, false), "place-no-response")).andExpect(status().isGatewayTimeout());
    assertThat((System.nanoTime() - start) / 1_000_000).isGreaterThanOrEqualTo(300);
    mvc.perform(confirmation(id, false)).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Test
  void read_errors_for_the_pending_check_loading_and_discarding() throws Exception {
    String id = previewId(null);
    mvc.perform(withScenario(get("/api/finance/orders/previews/pending"), "pending-check-error")).andExpect(status().isInternalServerError());
    mvc.perform(withScenario(get("/api/finance/orders/previews/" + id), "preview-load-error")).andExpect(status().isInternalServerError());
    mvc.perform(withScenario(delete("/api/finance/orders/previews/" + id), "discard-error")).andExpect(status().isInternalServerError());
    // Each scenario only touches its own call.
    mvc.perform(withScenario(get("/api/finance/orders/previews/" + id), "pending-check-error")).andExpect(status().isOk());
  }
}
