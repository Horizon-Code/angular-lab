package dev.horizoncode.financebff.api;

import static dev.horizoncode.financebff.support.TestData.confirm;
import static dev.horizoncode.financebff.support.TestData.draft;
import static org.assertj.core.api.Assertions.assertThat;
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
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * Plan phase 7, server side: orders after placement. The simulated bank executes them on a fixed
 * schedule (market after 5 s; limit/stop in two halves at 5 s and 65 s while the price allows), cash
 * and positions follow the executions, and the client can modify or cancel what is still open
 * (domain rule 5) with optimistic locking. Each test has its own client (5,000 EUR) and its own EUR
 * instrument priced 100.00 (tick 0.01; fee 0.1 %, minimum 1.50).
 */
@IntegrationTest
class OrderLifecycleTest {

  private static final Instant T0 = Instant.parse("2026-12-19T10:00:00Z");
  private static final String ORDERS = "/api/finance/orders";

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired MutableClock clock;

  private TestData.Client client;
  private String symbol;

  @BeforeEach
  void ownClientAndInstrument() {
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

  // ── helpers ──

  private String place(String side, String type, String quantity, String price) throws Exception {
    String preview =
        mvc.perform(post(ORDERS + "/previews").contentType(MediaType.APPLICATION_JSON).content(draft(symbol, side, type, quantity, price, client.cashAccountId())))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    String previewId = JsonPath.read(preview, "$.previewId");
    String placed =
        mvc.perform(post(ORDERS).contentType(MediaType.APPLICATION_JSON).content(confirm(previewId, false)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.outcome").value("accepted"))
            .andReturn()
            .getResponse()
            .getContentAsString();
    return JsonPath.read(placed, "$.orderId");
  }

  private ResultActions order(String id) throws Exception {
    return mvc.perform(get(ORDERS + "/" + id));
  }

  private ResultActions modify(String id, String quantity, String price, int version) throws Exception {
    String priceField = price == null ? "" : ", \"price\": " + price;
    return mvc.perform(
        patch(ORDERS + "/" + id)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"quantity\": %s%s, \"expectedVersion\": %d}".formatted(quantity, priceField, version)));
  }

  private ResultActions cancel(String id, int version) throws Exception {
    return mvc.perform(
        post(ORDERS + "/" + id + "/cancellation").contentType(MediaType.APPLICATION_JSON).content("{\"expectedVersion\": %d}".formatted(version)));
  }

  private int version(String id) throws Exception {
    return JsonPath.read(order(id).andReturn().getResponse().getContentAsString(), "$.version");
  }

  private BigDecimal buyingPower() throws Exception {
    Object amount = JsonPath.read(mvc.perform(get("/api/finance/cash-account")).andReturn().getResponse().getContentAsString(), "$.available.amount");
    return new BigDecimal(amount.toString());
  }

  private BigDecimal cash() {
    return jdbc.sql("SELECT available FROM cash_account WHERE id = :id").param("id", client.cashAccountId()).query(BigDecimal.class).single();
  }

  private BigDecimal position() {
    return jdbc.sql("SELECT COALESCE(SUM(quantity), 0) FROM position WHERE client_id = :c AND symbol = :s")
        .param("c", client.id())
        .param("s", symbol)
        .query(BigDecimal.class)
        .single();
  }

  private void after(Duration duration) {
    clock.fixAt(T0.plus(duration));
  }

  // ── execution ──

  @Test
  void aMarketBuyExecutesAfterFiveSecondsAndCashAndPositionFollow() throws Exception {
    String id = place("buy", "market", "2", null);
    order(id).andExpect(jsonPath("$.status").value("open")).andExpect(jsonPath("$.executedQuantity").value(0));
    assertThat(buyingPower()).isEqualByComparingTo("4798.50"); // 200 + 1.50 fee reserved

    after(Duration.ofSeconds(5));
    order(id)
        .andExpect(jsonPath("$.status").value("executed"))
        .andExpect(jsonPath("$.executedQuantity").value(2))
        .andExpect(jsonPath("$.remainingQuantity").value(0))
        .andExpect(jsonPath("$.averageExecutedPrice").value(100))
        .andExpect(jsonPath("$.feesCharged.amount").value(1.5))
        .andExpect(jsonPath("$.changeable").value(false));
    assertThat(cash()).isEqualByComparingTo("4798.50");
    assertThat(position()).isEqualByComparingTo("2");
    assertThat(buyingPower()).as("nothing reserved once executed").isEqualByComparingTo("4798.50");
  }

  @Test
  void aLimitBuyWhosePriceIsReachedExecutesInTwoHalves() throws Exception {
    String id = place("buy", "limit", "4", "100"); // 400 + 1.50 = 401.50 reserved

    after(Duration.ofSeconds(5));
    order(id)
        .andExpect(jsonPath("$.status").value("partially-executed"))
        .andExpect(jsonPath("$.executedQuantity").value(2))
        .andExpect(jsonPath("$.remainingQuantity").value(2))
        .andExpect(jsonPath("$.changeable").value(true));
    assertThat(cash()).isEqualByComparingTo("4798.50"); // 200 + the whole fee, once
    assertThat(buyingPower()).as("half the estimate still reserved").isEqualByComparingTo("4597.75");

    after(Duration.ofSeconds(65));
    order(id).andExpect(jsonPath("$.status").value("executed")).andExpect(jsonPath("$.executedQuantity").value(4));
    assertThat(cash()).isEqualByComparingTo("4598.50");
    assertThat(buyingPower()).isEqualByComparingTo("4598.50");
    assertThat(position()).isEqualByComparingTo("4");
  }

  @Test
  void aLimitBuyBelowThePriceStaysOpenAndKeepsItsReservation() throws Exception {
    String id = place("buy", "limit", "3", "90"); // 270 + 1.50
    after(Duration.ofMinutes(10));
    order(id).andExpect(jsonPath("$.status").value("open")).andExpect(jsonPath("$.executedQuantity").value(0));
    assertThat(buyingPower()).isEqualByComparingTo("4728.50");
    assertThat(cash()).isEqualByComparingTo("5000");
  }

  @Test
  void theListShowsOrdersNewestFirstAndNeverPreviews() throws Exception {
    String first = place("buy", "limit", "1", "90");
    after(Duration.ofSeconds(1));
    String second = place("buy", "limit", "1", "91");
    mvc.perform(post(ORDERS + "/previews").contentType(MediaType.APPLICATION_JSON).content(draft(symbol, "buy", "limit", "1", "92", client.cashAccountId())));

    mvc.perform(get(ORDERS))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.length()").value(2))
        .andExpect(jsonPath("$[0].orderId").value(second))
        .andExpect(jsonPath("$[1].orderId").value(first));
  }

  @Test
  void aClientWithNoOrdersGetsAnEmptyList() throws Exception {
    mvc.perform(get(ORDERS)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void aSellThatExecutesPaysCashLessTheFeeAndReducesThePosition() throws Exception {
    TestData.givePosition(jdbc, client, symbol, "10");
    String id = place("sell", "limit", "4", "100"); // market 100 ≥ limit 100: executes in two halves

    after(Duration.ofSeconds(5));
    order(id).andExpect(jsonPath("$.status").value("partially-executed")).andExpect(jsonPath("$.executedQuantity").value(2));
    assertThat(cash()).isEqualByComparingTo("5198.50"); // +200, minus the whole order's fee (1.50), once
    assertThat(position()).isEqualByComparingTo("8");
    java.util.List<Object> held =
        JsonPath.read(
            mvc.perform(get("/api/finance/instruments")).andReturn().getResponse().getContentAsString(),
            "$[?(@.symbol == '" + symbol + "')].held");
    assertThat(new BigDecimal(held.get(0).toString())).as("8 held minus the 2 this sell still holds back").isEqualByComparingTo("6");

    int v = version(id);
    modify(id, "11", null, v).andExpect(status().is(422)).andExpect(jsonPath("$.reason").value("position-exceeded")); // 9 to go > 6 + 2
    modify(id, "10", null, v).andExpect(status().isOk()).andExpect(jsonPath("$.remainingQuantity").value(8)); // 8 to go = 6 + 2

    after(Duration.ofSeconds(65));
    order(id).andExpect(jsonPath("$.status").value("executed")).andExpect(jsonPath("$.executedQuantity").value(10));
    assertThat(position()).isZero();
    assertThat(cash()).isEqualByComparingTo("5998.50"); // 1,000 of sales minus one 1.50 fee
  }

  @Test
  void anExecutionInAnotherCurrencyIsConvertedToTheCashAccountsCurrency() throws Exception {
    symbol = "U" + System.nanoTime() % 100000;
    jdbc.sql("INSERT INTO instrument (symbol, name, price, currency, tick_size, display_order) VALUES (:s, :n, 100, 'USD', 0.01, 999)")
        .param("s", symbol)
        .param("n", "Test USD instrument " + symbol)
        .update();
    String id = place("buy", "market", "2", null);
    after(Duration.ofSeconds(5));
    order(id).andExpect(jsonPath("$.status").value("executed")).andExpect(jsonPath("$.feesCharged.currency").value("EUR"));
    assertThat(cash()).isEqualByComparingTo("4814.50"); // 200 USD × 0.92 = 184.00 EUR + 1.50 EUR fee

    String pence = "P" + System.nanoTime() % 100000;
    jdbc.sql("INSERT INTO instrument (symbol, name, price, currency, tick_size, display_order) VALUES (:s, :n, 1000, 'GBp', 0.5, 999)")
        .param("s", pence)
        .param("n", "Test GBp instrument " + pence)
        .update();
    symbol = pence;
    String gbp = place("buy", "market", "10", null);
    after(Duration.ofSeconds(10));
    order(gbp).andExpect(jsonPath("$.status").value("executed")).andExpect(jsonPath("$.tradingCurrency").value("GBp"));
    assertThat(cash()).isEqualByComparingTo("4696.00"); // 10,000 GBp = 100 GBP × 1.17 = 117.00 EUR + 1.50 EUR fee
  }

  // ── modify ──

  @Test
  void modifyingAnOpenOrderRevalidatesAndBumpsTheVersion() throws Exception {
    String id = place("buy", "limit", "3", "90");

    modify(id, "60", "90", 0)
        .andExpect(status().is(422))
        .andExpect(jsonPath("$.type").value("/problems/amendment-rejected"))
        .andExpect(jsonPath("$.reason").value("insufficient-funds"))
        .andExpect(jsonPath("$.order.version").value(0));
    modify(id, "5", "90.005", 0).andExpect(status().is(422)).andExpect(jsonPath("$.reason").value("invalid-price"));

    modify(id, "5", "95", 0)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.quantity").value(5))
        .andExpect(jsonPath("$.price").value(95))
        .andExpect(jsonPath("$.version").value(1))
        .andExpect(jsonPath("$.estimatedTotal.amount").value(476.5));
    assertThat(buyingPower()).isEqualByComparingTo("4523.50");
  }

  @Test
  void aChangeBasedOnAnOldVersionIsRefusedWithTheCurrentOrder() throws Exception {
    String id = place("buy", "limit", "3", "90");
    modify(id, "4", null, 0).andExpect(status().isOk());

    modify(id, "6", null, 0)
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.type").value("/problems/order-changed"))
        .andExpect(jsonPath("$.order.quantity").value(4))
        .andExpect(jsonPath("$.order.version").value(1));
    cancel(id, 0).andExpect(status().isConflict()).andExpect(jsonPath("$.type").value("/problems/order-changed"));
  }

  @Test
  void anExecutionAlsoChangesTheVersion() throws Exception {
    String id = place("buy", "limit", "4", "100");
    after(Duration.ofSeconds(5)); // the bank executes half: version 1, though the client still holds version 0
    modify(id, "6", null, 0).andExpect(status().isConflict()).andExpect(jsonPath("$.order.status").value("partially-executed"));
  }

  @Test
  void aPartlyExecutedOrderOnlyChangesItsRemainingQuantity() throws Exception {
    String id = place("buy", "limit", "4", "100");
    after(Duration.ofSeconds(5));
    int v = version(id);

    modify(id, "4", "99", v).andExpect(status().isBadRequest()).andExpect(jsonPath("$.type").value("/problems/invalid-amendment"));
    modify(id, "2", null, v).andExpect(status().isBadRequest()).andExpect(jsonPath("$.type").value("/problems/invalid-amendment"));
    modify(id, "6", null, v)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.quantity").value(6))
        .andExpect(jsonPath("$.executedQuantity").value(2))
        .andExpect(jsonPath("$.remainingQuantity").value(4));
  }

  @Test
  void aMarketOrderHasNoPriceToChange() throws Exception {
    String id = place("buy", "market", "2", null);
    modify(id, "3", "100", 0).andExpect(status().isBadRequest()).andExpect(jsonPath("$.type").value("/problems/invalid-amendment"));
  }

  @Test
  void aSellCannotGrowBeyondWhatTheClientHolds() throws Exception {
    TestData.givePosition(jdbc, client, symbol, "10");
    String id = place("sell", "limit", "4", "120"); // above the price: stays open
    modify(id, "10", null, 0).andExpect(status().isOk()); // its own 4 plus the 6 still free
    modify(id, "11", null, 1).andExpect(status().is(422)).andExpect(jsonPath("$.reason").value("position-exceeded"));
  }

  // ── cancel ──

  @Test
  void cancellingAnOpenBuyReleasesItsReservation() throws Exception {
    String id = place("buy", "limit", "3", "90");
    assertThat(buyingPower()).isEqualByComparingTo("4728.50");

    cancel(id, 0)
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("cancelled"))
        .andExpect(jsonPath("$.changeable").value(false))
        .andExpect(jsonPath("$.remainingQuantity").value(0));
    assertThat(buyingPower()).isEqualByComparingTo("5000");

    cancel(id, 1).andExpect(status().isConflict()).andExpect(jsonPath("$.type").value("/problems/order-not-changeable"));
    modify(id, "4", null, 1).andExpect(status().isConflict()).andExpect(jsonPath("$.type").value("/problems/order-not-changeable"));
  }

  @Test
  void cancellingAPartlyExecutedOrderKeepsWhatExecuted() throws Exception {
    String id = place("buy", "limit", "4", "100");
    after(Duration.ofSeconds(5));
    cancel(id, version(id)).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("cancelled")).andExpect(jsonPath("$.executedQuantity").value(2));

    after(Duration.ofMinutes(5)); // the bank executes nothing more
    order(id).andExpect(jsonPath("$.executedQuantity").value(2));
    assertThat(position()).isEqualByComparingTo("2");
    assertThat(buyingPower()).isEqualByComparingTo("4798.50");
  }

  @Test
  void theFeeFollowsWhatExecutedSoACancelledRestCostsNoFee() throws Exception {
    String id = place("buy", "limit", "40", "100"); // estimate 4,000 + 4.00 fee
    after(Duration.ofSeconds(5)); // 20 execute: 2,000 → fee 2.00
    order(id).andExpect(jsonPath("$.feesCharged.amount").value(2.0));
    assertThat(cash()).isEqualByComparingTo("2998.00");

    cancel(id, version(id)).andExpect(status().isOk());
    after(Duration.ofMinutes(5));
    order(id).andExpect(jsonPath("$.feesCharged.amount").value(2.0));
    assertThat(cash()).as("no fee for the 20 that never executed").isEqualByComparingTo("2998.00");
  }

  @Test
  void theMinimumFeeIsChargedOnceAcrossExecutions() throws Exception {
    String id = place("buy", "limit", "4", "100");
    after(Duration.ofSeconds(65));
    order(id).andExpect(jsonPath("$.status").value("executed")).andExpect(jsonPath("$.feesCharged.amount").value(1.5));
  }

  @Test
  void anExecutedOrderCannotBeCancelled() throws Exception {
    String id = place("buy", "market", "1", null);
    after(Duration.ofSeconds(5));
    cancel(id, 0).andExpect(status().isConflict()).andExpect(jsonPath("$.type").value("/problems/order-not-changeable")).andExpect(jsonPath("$.order.status").value("executed"));
  }

  // ── ownership and replay ──

  @Test
  void anotherClientsOrderDoesNotExist() throws Exception {
    String id = place("buy", "limit", "1", "90");
    TestClient.use(TestData.newClient(jdbc, "100").id());
    order(id).andExpect(status().isNotFound()).andExpect(jsonPath("$.type").value("/problems/order-not-found"));
    modify(id, "2", null, 0).andExpect(status().isNotFound());
    cancel(id, 0).andExpect(status().isNotFound());
    mvc.perform(get(ORDERS)).andExpect(jsonPath("$.length()").value(0));
  }

  @Test
  void aReplayedConfirmationRepeatsThePlacementAnswerWhateverHappenedLater() throws Exception {
    String preview =
        mvc.perform(post(ORDERS + "/previews").contentType(MediaType.APPLICATION_JSON).content(draft(symbol, "buy", "limit", "1", "90", client.cashAccountId())))
            .andReturn()
            .getResponse()
            .getContentAsString();
    String previewId = JsonPath.read(preview, "$.previewId");
    String orderId =
        JsonPath.read(
            mvc.perform(post(ORDERS).contentType(MediaType.APPLICATION_JSON).content(confirm(previewId, false))).andReturn().getResponse().getContentAsString(),
            "$.orderId");
    cancel(orderId, 0).andExpect(status().isOk());

    mvc.perform(post(ORDERS).contentType(MediaType.APPLICATION_JSON).content(confirm(previewId, false)))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.orderId").value(orderId))
        .andExpect(jsonPath("$.orderStatus").value("open"));
  }
}
