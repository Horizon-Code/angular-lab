package dev.horizoncode.financebff.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import dev.horizoncode.financebff.support.IntegrationTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** The five endpoints of the contract, end to end through Spring MVC. */
@IntegrationTest
class FinanceContractEndpointsTest {

  @Autowired MockMvc mvc;

  private ResultActions preview(String body) throws Exception {
    return mvc.perform(post("/api/finance/orders/previews").contentType(MediaType.APPLICATION_JSON).content(body));
  }

  private static String draft(String symbol, String side, String type, String quantity, String price) {
    String priceField = price == null ? "" : ", \"price\": " + price;
    return """
        {"symbol": "%s", "side": "%s", "type": "%s", "quantity": %s%s, "cashAccountId": "cash-eur-1"}"""
        .formatted(symbol, side, type, quantity, priceField);
  }

  @Test
  void serves_instruments_cash_account_and_rates() throws Exception {
    mvc.perform(get("/api/finance/instruments"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].symbol").value("VWCE"))
        .andExpect(jsonPath("$[?(@.symbol == 'BRIT')].currency").value("GBp"));
    mvc.perform(get("/api/finance/cash-account"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.available.currency").value("EUR"));
    mvc.perform(get("/api/finance/rates"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$['USD->EUR']").value(0.92));
  }

  @Test
  void prices_a_usd_order_in_the_eur_account_with_fees_and_the_rate_used() throws Exception {
    // 10 × 212.35 USD × 0.92 = 1,953.62 EUR; fee 0.1 % = 1.95 EUR
    preview(draft("ACME", "buy", "market", "10", null))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.outcome").value("ok"))
        .andExpect(jsonPath("$.estimatedTotal.amount").value(1955.57))
        .andExpect(jsonPath("$.estimatedTotal.currency").value("EUR"))
        .andExpect(jsonPath("$.fees.amount").value(1.95))
        .andExpect(jsonPath("$.fxRate").value(0.92))
        .andExpect(jsonPath("$.consentRequired").value(false));
  }

  @Test
  void charges_the_minimum_fee_and_shows_no_rate_for_a_small_eur_order() throws Exception {
    preview(draft("VWCE", "buy", "market", "1", null))
        .andExpect(jsonPath("$.estimatedTotal.amount").value(129.9))
        .andExpect(jsonPath("$.fees.amount").value(1.5))
        .andExpect(jsonPath("$.fxRate").doesNotExist());
  }

  @Test
  void the_server_decides_insufficient_funds() throws Exception {
    preview(draft("ACME", "buy", "market", "100", null))
        .andExpect(jsonPath("$.outcome").value("rejected"))
        .andExpect(jsonPath("$.reason").value("insufficient-funds"));
  }

  @Test
  void selling_more_than_held_is_rejected() throws Exception {
    preview(draft("VWCE", "sell", "market", "13", null)).andExpect(jsonPath("$.reason").value("position-exceeded"));
  }

  @Test
  void a_price_off_the_tick_grid_is_rejected_as_invalid_price() throws Exception {
    preview(draft("BRIT", "buy", "limit", "1", "1245.25")).andExpect(jsonPath("$.reason").value("invalid-price"));
  }

  @Test
  void a_fractional_quantity_is_a_bad_request_with_the_issue() throws Exception {
    preview(draft("VWCE", "buy", "market", "1.5", null))
        .andExpect(status().isBadRequest())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
        .andExpect(jsonPath("$.issues[0]").value("quantity-not-whole"));
  }

  @Test
  void an_unknown_instrument_is_a_bad_request_not_a_rejection() throws Exception {
    preview(draft("NOPE", "buy", "market", "1", null))
        .andExpect(status().isBadRequest())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void a_malformed_body_is_a_problem_details_400() throws Exception {
    preview("{\"symbol\": \"VWCE\", \"side\": \"hold\"}")
        .andExpect(status().isBadRequest())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void a_huge_number_is_refused_before_any_arithmetic() throws Exception {
    // 12 characters that would otherwise ask BigDecimal for a billion-digit number
    preview(draft("VWCE", "buy", "market", "1e999999999", null))
        .andExpect(status().isBadRequest())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
    preview(draft("VWCE", "buy", "limit", "1", "1e999999999")).andExpect(status().isBadRequest());
  }

  @Test
  void pence_are_priced_through_pounds_with_the_rate_per_pound() throws Exception {
    // 3 × 250 GBp = 7.50 GBP × 1.17 = 8.775 → 8.78 EUR; minimum fee 1.50
    preview(draft("BRIT", "buy", "limit", "3", "250"))
        .andExpect(jsonPath("$.estimatedTotal.amount").value(10.28))
        .andExpect(jsonPath("$.fxRate").value(1.17));
  }

  @Test
  void a_method_outside_the_contract_is_a_problem_details_405() throws Exception {
    // The old in-browser mock answered 404 here; a real server says 405 Method Not Allowed.
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/finance/orders"))
        .andExpect(status().isMethodNotAllowed())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void a_malformed_preview_id_is_a_400() throws Exception {
    mvc.perform(get("/api/finance/orders/previews/not a valid id!"))
        .andExpect(status().isBadRequest())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void an_unknown_preview_is_a_404() throws Exception {
    mvc.perform(post("/api/finance/orders").contentType(MediaType.APPLICATION_JSON).content("{\"previewId\": \"pv_nope\", \"consentAccepted\": false}"))
        .andExpect(status().isNotFound())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
  }

  @Test
  void a_preview_is_single_use_the_second_confirmation_replays_the_first_order() throws Exception {
    String body = preview(draft("VWCE", "buy", "market", "1", null)).andReturn().getResponse().getContentAsString();
    String previewId = JsonPath.read(body, "$.previewId");
    assertThat(previewId).startsWith("pv_");

    String place = "{\"previewId\": \"%s\", \"consentAccepted\": false}".formatted(previewId);
    String first = mvc.perform(post("/api/finance/orders").contentType(MediaType.APPLICATION_JSON).content(place))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.outcome").value("accepted"))
        .andExpect(jsonPath("$.status").value("open"))
        .andReturn().getResponse().getContentAsString();

    mvc.perform(post("/api/finance/orders").contentType(MediaType.APPLICATION_JSON).content(place))
        .andExpect(status().isConflict())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
        .andExpect(jsonPath("$.type").value("/problems/preview-already-used"))
        .andExpect(jsonPath("$.orderId").value((String) JsonPath.read(first, "$.orderId")))
        .andExpect(jsonPath("$.orderStatus").value("open"))
        .andExpect(jsonPath("$.draft.symbol").value("VWCE"));
  }
}
