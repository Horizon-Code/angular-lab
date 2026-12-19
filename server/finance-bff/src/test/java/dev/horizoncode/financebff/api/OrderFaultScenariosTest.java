package dev.horizoncode.financebff.api;

import static dev.horizoncode.financebff.support.TestData.confirm;
import static dev.horizoncode.financebff.support.TestData.draft;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import dev.horizoncode.financebff.support.IntegrationTest;
import dev.horizoncode.financebff.support.MutableClock;
import dev.horizoncode.financebff.support.TestClient;
import dev.horizoncode.financebff.support.TestData;
import java.time.Instant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * The order-list scenarios of spec banking-orders ("Server work needed"), only with the {@code
 * faults} profile: orders-empty, place-held, amendment-invalid, change-no-response,
 * cancel-error-after-cancelling. (Without the profile the header is ignored: FaultInjectionDisabledTest.)
 */
@IntegrationTest
@ActiveProfiles("faults")
@TestPropertySource(properties = {"lab.faults.slow-delay=300ms", "lab.faults.no-response-delay=300ms"})
class OrderFaultScenariosTest {

  private static final Instant T0 = Instant.parse("2026-12-19T10:00:00Z");
  private static final String ORDERS = "/api/finance/orders";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired MutableClock clock;

  private TestData.Client client;
  private String symbol;

  @BeforeEach
  void ownClient() {
    clock.fixAt(T0);
    client = TestData.newClient(jdbc, "5000");
    symbol = TestData.newInstrument(jdbc, "100");
    TestClient.use(client.id());
  }

  @AfterEach
  void reset() {
    clock.reset();
    TestClient.reset();
  }

  private String place(String type, String quantity, String price, String scenario) throws Exception {
    String preview =
        mvc.perform(post(ORDERS + "/previews").contentType(MediaType.APPLICATION_JSON).content(draft(symbol, "buy", type, quantity, price, client.cashAccountId())))
            .andReturn()
            .getResponse()
            .getContentAsString();
    String previewId = JsonPath.read(preview, "$.previewId");
    var confirmation = post(ORDERS).contentType(MediaType.APPLICATION_JSON).content(confirm(previewId, false));
    if (scenario != null) {
      confirmation.header("X-Lab-Scenario", scenario);
    }
    return JsonPath.read(mvc.perform(confirmation).andExpect(status().isOk()).andReturn().getResponse().getContentAsString(), "$.orderId");
  }

  private ResultActions modify(String id, String quantity, int version, String scenario) throws Exception {
    return mvc.perform(
        patch(ORDERS + "/" + id)
            .header("X-Lab-Scenario", scenario)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"quantity\": %s, \"expectedVersion\": %d}".formatted(quantity, version)));
  }

  private ResultActions cancel(String id, int version, String scenario) throws Exception {
    return mvc.perform(
        post(ORDERS + "/" + id + "/cancellation")
            .header("X-Lab-Scenario", scenario)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"expectedVersion\": %d}".formatted(version)));
  }

  @Test
  void ordersEmptyAnswersAnEmptyListOnlyForTheList() throws Exception {
    String id = place("limit", "1", "90", null);
    mvc.perform(get(ORDERS).header("X-Lab-Scenario", "orders-empty")).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(get(ORDERS + "/" + id).header("X-Lab-Scenario", "orders-empty")).andExpect(status().isOk());
    mvc.perform(get(ORDERS)).andExpect(jsonPath("$.length()").value(1));
  }

  @Test
  void placeHeldKeepsAMarketOrderOpenWhateverComesLater() throws Exception {
    String held = place("market", "2", null, "place-held");
    String normal = place("market", "1", null, null);
    clock.fixAt(T0.plusSeconds(600));
    mvc.perform(get(ORDERS + "/" + held).header("X-Lab-Scenario", "accepted")).andExpect(jsonPath("$.status").value("open"));
    mvc.perform(get(ORDERS + "/" + normal)).andExpect(jsonPath("$.status").value("executed"));
    modify(held, "3", 0, "accepted").andExpect(status().isOk()).andExpect(jsonPath("$.quantity").value(3));
  }

  @Test
  void amendmentInvalidAnswers400AndChangesNothing() throws Exception {
    String id = place("limit", "1", "90", null);
    modify(id, "2", 0, "amendment-invalid")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.type").value("/problems/invalid-amendment"))
        .andExpect(jsonPath("$.detail").value("This change leaves the order as it is."));
    mvc.perform(get(ORDERS + "/" + id)).andExpect(jsonPath("$.quantity").value(1)).andExpect(jsonPath("$.version").value(0));
  }

  @Test
  void changeNoResponseLosesOnlyTheFirstChangeAndChangesNothing() throws Exception {
    String id = place("limit", "1", "90", null);
    modify(id, "2", 0, "change-no-response").andExpect(status().isGatewayTimeout());
    mvc.perform(get(ORDERS + "/" + id)).andExpect(jsonPath("$.version").value(0));
    modify(id, "2", 0, "change-no-response").andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));

    String other = place("limit", "1", "90", null);
    cancel(other, 0, "change-no-response").andExpect(status().isGatewayTimeout());
    cancel(other, 0, "change-no-response").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("cancelled"));
  }

  @Test
  void cancelErrorAfterCancellingCancelsThenLosesTheAnswer() throws Exception {
    String id = place("limit", "1", "90", null);
    cancel(id, 0, "cancel-error-after-cancelling").andExpect(status().isInternalServerError());
    mvc.perform(get(ORDERS + "/" + id)).andExpect(jsonPath("$.status").value("cancelled"));
    cancel(id, 0, "cancel-error-after-cancelling")
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.type").value("/problems/order-not-changeable"))
        .andExpect(jsonPath("$.order.status").value("cancelled"));
  }

  @Test
  void ordersCarryTheTradingCurrency() throws Exception {
    String id = place("limit", "1", "90", null);
    mvc.perform(get(ORDERS + "/" + id)).andExpect(jsonPath("$.tradingCurrency").value("EUR"));
  }
}
