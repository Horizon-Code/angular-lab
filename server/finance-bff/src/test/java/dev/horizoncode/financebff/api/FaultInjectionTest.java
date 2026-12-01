package dev.horizoncode.financebff.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import dev.horizoncode.financebff.support.IntegrationTest;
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
@TestPropertySource(properties = "lab.faults.slow-delay=300ms")
class FaultInjectionTest {

  private static final String DRAFT =
      """
      {"symbol": "ACME", "side": "buy", "type": "market", "quantity": 10, "cashAccountId": "cash-eur-1"}""";

  @Autowired MockMvc mvc;

  private static MockHttpServletRequestBuilder withScenario(MockHttpServletRequestBuilder request, String scenario) {
    return request.header("X-Lab-Scenario", scenario);
  }

  private static MockHttpServletRequestBuilder preview() {
    return post("/api/finance/orders/preview").contentType(MediaType.APPLICATION_JSON).content(DRAFT);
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
}
