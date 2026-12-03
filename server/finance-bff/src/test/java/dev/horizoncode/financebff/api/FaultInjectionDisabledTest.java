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
}
