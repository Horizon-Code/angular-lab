package dev.horizoncode.financebff.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import dev.horizoncode.financebff.support.IntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** Without the {@code faults} profile (the default, and production) the header does nothing. */
@IntegrationTest
class FaultInjectionDisabledTest {

  @Autowired MockMvc mvc;

  @Test
  void the_scenario_header_is_ignored_when_the_profile_is_off() throws Exception {
    mvc.perform(get("/api/finance/instruments").header("X-Lab-Scenario", "server-error")).andExpect(status().isOk());
    mvc.perform(get("/api/finance/instruments").header("X-Lab-Scenario", "empty")).andExpect(jsonPath("$[?(@.symbol == 'VWCE')]").exists());
    mvc.perform(
            post("/api/finance/orders/previews")
                .header("X-Lab-Scenario", "rejected:market-closed")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"symbol\":\"VWCE\",\"side\":\"buy\",\"type\":\"market\",\"quantity\":1,\"cashAccountId\":\"cash-eur-1\"}"))
        .andExpect(jsonPath("$.outcome").value("ok"));
  }

  @Test
  void confirm_time_scenarios_are_ignored_too() throws Exception {
    String body = mvc.perform(post("/api/finance/orders/previews").contentType(MediaType.APPLICATION_JSON)
            .content("{\"symbol\":\"VWCE\",\"side\":\"buy\",\"type\":\"market\",\"quantity\":1,\"cashAccountId\":\"cash-eur-1\"}"))
        .andReturn().getResponse().getContentAsString();
    String id = com.jayway.jsonpath.JsonPath.read(body, "$.previewId");
    mvc.perform(post("/api/finance/orders").header("X-Lab-Scenario", "confirm-rejected:market-closed")
            .contentType(MediaType.APPLICATION_JSON).content("{\"previewId\":\"%s\",\"consentAccepted\":false}".formatted(id)))
        .andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Autowired org.springframework.jdbc.core.simple.JdbcClient jdbc;
  @Autowired dev.horizoncode.financebff.support.MutableClock clock;

  @Test
  void order_list_scenarios_are_ignored_too() throws Exception {
    var client = dev.horizoncode.financebff.support.TestData.newClient(jdbc, "5000");
    dev.horizoncode.financebff.support.TestClient.use(client.id());
    clock.fixAt(java.time.Instant.parse("2026-12-19T10:00:00Z"));
    try {
      String body = mvc.perform(post("/api/finance/orders/previews").contentType(MediaType.APPLICATION_JSON)
              .content(dev.horizoncode.financebff.support.TestData.draft("VWCE", "buy", "market", "1", null, client.cashAccountId())))
          .andReturn().getResponse().getContentAsString();
      String previewId = com.jayway.jsonpath.JsonPath.read(body, "$.previewId");
      String placed = mvc.perform(post("/api/finance/orders").header("X-Lab-Scenario", "place-held")
              .contentType(MediaType.APPLICATION_JSON).content("{\"previewId\":\"%s\",\"consentAccepted\":false}".formatted(previewId)))
          .andReturn().getResponse().getContentAsString();
      String orderId = com.jayway.jsonpath.JsonPath.read(placed, "$.orderId");

      clock.fixAt(java.time.Instant.parse("2026-12-19T10:00:10Z"));
      mvc.perform(get("/api/finance/orders").header("X-Lab-Scenario", "orders-empty")).andExpect(jsonPath("$.length()").value(1));
      mvc.perform(get("/api/finance/orders/" + orderId)).andExpect(jsonPath("$.status").value("executed")); // not held
    } finally {
      clock.reset();
      dev.horizoncode.financebff.support.TestClient.reset();
    }
  }
}
