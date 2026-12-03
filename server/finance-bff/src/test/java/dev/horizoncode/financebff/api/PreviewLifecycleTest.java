package dev.horizoncode.financebff.api;

import static dev.horizoncode.financebff.support.TestData.confirm;
import static dev.horizoncode.financebff.support.TestData.draft;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewAlreadyUsedException;
import dev.horizoncode.financebff.support.IntegrationTest;
import dev.horizoncode.financebff.support.MutableClock;
import dev.horizoncode.financebff.support.TestClient;
import dev.horizoncode.financebff.support.TestData;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/**
 * Spec banking-review-server-preview, "Server obligations without a UI": single use, owner, expiry,
 * replacement, re-validation (1 % price tolerance) and cash reservations. Each test has its own
 * client and, where prices move, its own instrument.
 */
@IntegrationTest
class PreviewLifecycleTest {

  private static final Instant T0 = Instant.parse("2026-12-03T10:00:00Z");

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired MutableClock clock;
  @Autowired PlaceOrder placeOrder;

  private TestData.Client client;

  @BeforeEach
  void ownClient() {
    clock.fixAt(T0);
    client = TestData.newClient(jdbc, "5000");
    TestClient.use(client.id());
  }

  @AfterEach
  void reset() {
    clock.reset();
    TestClient.reset();
  }

  private ResultActions previewOf(String symbol, String side, String type, String quantity, String price) throws Exception {
    return mvc.perform(post("/api/finance/orders/previews").contentType(MediaType.APPLICATION_JSON)
        .content(draft(symbol, side, type, quantity, price, client.cashAccountId())));
  }

  private String previewId(String symbol, String side, String type, String quantity, String price) throws Exception {
    return JsonPath.read(previewOf(symbol, side, type, quantity, price).andReturn().getResponse().getContentAsString(), "$.previewId");
  }

  private ResultActions confirmIt(String previewId) throws Exception {
    return mvc.perform(post("/api/finance/orders").contentType(MediaType.APPLICATION_JSON).content(confirm(previewId, false)));
  }

  @Test
  void the_preview_is_stored_with_its_draft_snapshot_and_expiry() throws Exception {
    previewOf("VWCE", "buy", "market", "1", null)
        .andExpect(jsonPath("$.outcome").value("ok"))
        .andExpect(jsonPath("$.draft.symbol").value("VWCE"))
        .andExpect(jsonPath("$.instrumentName").value("Global equity ETF (EUR)"))
        .andExpect(jsonPath("$.estimatedValue.amount").value(128.4))
        .andExpect(jsonPath("$.createdAt").value("2026-12-03T10:00:00Z"))
        .andExpect(jsonPath("$.expiresAt").value("2026-12-03T10:03:00Z"));
  }

  @Test
  void a_limit_preview_lives_until_the_session_closes() throws Exception {
    previewOf("VWCE", "buy", "limit", "1", "120").andExpect(jsonPath("$.expiresAt").value("2026-12-04T00:00:00Z"));
  }

  @Test
  void the_owner_reads_it_and_finds_it_pending() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    mvc.perform(get("/api/finance/orders/previews/" + id)).andExpect(status().isOk()).andExpect(jsonPath("$.previewId").value(id));
    mvc.perform(get("/api/finance/orders/previews/pending")).andExpect(status().isOk()).andExpect(jsonPath("$.previewId").value(id));
  }

  @Test
  void another_client_gets_404_everywhere_and_sees_nothing_pending() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    TestClient.use("someone-else");

    mvc.perform(get("/api/finance/orders/previews/" + id)).andExpect(status().isNotFound())
        .andExpect(jsonPath("$.type").value("/problems/preview-not-found"));
    mvc.perform(delete("/api/finance/orders/previews/" + id)).andExpect(status().isNotFound());
    confirmIt(id).andExpect(status().isNotFound());
    mvc.perform(get("/api/finance/orders/previews/pending")).andExpect(status().isNoContent());
  }

  @Test
  void a_new_preview_replaces_the_pending_one() throws Exception {
    String first = previewId("VWCE", "buy", "market", "1", null);
    String second = previewId("VWCE", "buy", "market", "2", null);

    mvc.perform(get("/api/finance/orders/previews/" + first)).andExpect(status().isNotFound());
    mvc.perform(get("/api/finance/orders/previews/pending")).andExpect(jsonPath("$.previewId").value(second));
  }

  @Test
  void an_expired_preview_answers_410_with_the_draft_and_is_no_longer_pending() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    clock.advance(Duration.ofMinutes(3));

    mvc.perform(get("/api/finance/orders/previews/" + id)).andExpect(status().isGone())
        .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
        .andExpect(jsonPath("$.type").value("/problems/preview-expired"))
        .andExpect(jsonPath("$.draft.symbol").value("VWCE"));
    confirmIt(id).andExpect(status().isGone());
    mvc.perform(get("/api/finance/orders/previews/pending")).andExpect(status().isNoContent());
    mvc.perform(delete("/api/finance/orders/previews/" + id)).andExpect(status().isNoContent());
  }

  @Test
  void one_second_before_expiry_it_can_still_be_confirmed() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    clock.advance(Duration.ofMinutes(3).minusSeconds(1));
    confirmIt(id).andExpect(status().isOk()).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Test
  void outcomes_are_remembered_for_24_hours_then_forgotten() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    confirmIt(id).andExpect(status().isOk());
    clock.advance(Duration.ofHours(23));
    mvc.perform(get("/api/finance/orders/previews/" + id)).andExpect(status().isConflict());
    clock.advance(Duration.ofHours(2));
    mvc.perform(get("/api/finance/orders/previews/" + id)).andExpect(status().isNotFound());
  }

  @Test
  void a_discarded_preview_is_gone() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    mvc.perform(delete("/api/finance/orders/previews/" + id)).andExpect(status().isNoContent());
    mvc.perform(get("/api/finance/orders/previews/" + id)).andExpect(status().isNotFound());
    confirmIt(id).andExpect(status().isNotFound());
    mvc.perform(get("/api/finance/orders/previews/pending")).andExpect(status().isNoContent());
  }

  @Test
  void a_used_preview_cannot_be_discarded() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    confirmIt(id).andExpect(status().isOk());
    mvc.perform(delete("/api/finance/orders/previews/" + id)).andExpect(status().isConflict());
  }

  @Test
  void concurrent_confirmations_place_exactly_one_order() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    int n = 6;
    CountDownLatch start = new CountDownLatch(1);
    String owner = client.id();
    Callable<String> confirmation = () -> {
      TestClient.use(owner);
      start.await();
      try {
        return switch (placeOrder.execute(id, false)) {
          case PlaceOrder.Placed placed -> "placed:" + placed.orderId();
          case PlaceOrder.Rejected rejected -> "rejected:" + rejected.reason();
        };
      } catch (PreviewAlreadyUsedException used) {
        return "409:" + used.preview().orderId() + ":" + used.preview().orderStatus();
      } finally {
        TestClient.reset();
      }
    };
    List<String> results = new ArrayList<>();
    try (ExecutorService pool = Executors.newFixedThreadPool(n)) {
      List<Future<String>> futures = new ArrayList<>();
      for (int i = 0; i < n; i++) {
        futures.add(pool.submit(confirmation));
      }
      start.countDown();
      for (Future<String> f : futures) {
        results.add(f.get());
      }
    }
    List<String> placed = results.stream().filter(r -> r.startsWith("placed:")).toList();
    assertThat(placed).hasSize(1);
    String orderId = placed.getFirst().substring("placed:".length());
    assertThat(results).filteredOn(r -> r.startsWith("409:")).hasSize(n - 1).allMatch(r -> r.equals("409:" + orderId + ":OPEN"));
    assertThat(jdbc.sql("SELECT COUNT(*) FROM client_order WHERE preview_id = :id").param("id", id).query(Integer.class).single()).isEqualTo(1);
  }

  @Test
  void a_price_rise_of_exactly_the_tolerance_is_accepted() throws Exception {
    String symbol = TestData.newInstrument(jdbc, "100.00");
    // 10 × 100.00 = 1,000.00 + fee 1.50 = 1,001.50; tolerance 1 % = 10.015
    String id = previewId(symbol, "buy", "market", "10", null);
    TestData.setPrice(jdbc, symbol, "101.00"); // 1,010.00 + 1.50 (minimum fee) = 1,011.50 → +10.00
    confirmIt(id).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Test
  void a_price_rise_above_the_tolerance_is_refused_and_uses_the_preview() throws Exception {
    String symbol = TestData.newInstrument(jdbc, "100.00");
    String id = previewId(symbol, "buy", "market", "10", null);
    TestData.setPrice(jdbc, symbol, "101.01"); // 1,010.10 + 1.50 = 1,011.60 → +10.10
    confirmIt(id).andExpect(status().isOk()).andExpect(jsonPath("$.outcome").value("rejected"))
        .andExpect(jsonPath("$.reason").value("price-changed"));
    confirmIt(id).andExpect(status().isConflict()).andExpect(jsonPath("$.reason").value("price-changed"));
    assertThat(jdbc.sql("SELECT COUNT(*) FROM client_order WHERE preview_id = :id").param("id", id).query(Integer.class).single()).isZero();
  }

  @Test
  void a_lower_price_never_refuses_a_buy() throws Exception {
    String symbol = TestData.newInstrument(jdbc, "100.00");
    String id = previewId(symbol, "buy", "market", "10", null);
    TestData.setPrice(jdbc, symbol, "90.00");
    confirmIt(id).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Test
  void confirming_re_checks_the_cash() throws Exception {
    String symbol = TestData.newInstrument(jdbc, "100.00");
    String first = previewId(symbol, "buy", "market", "30", null); // 3,003.00
    confirmIt(first).andExpect(jsonPath("$.outcome").value("accepted")); // buying power now 1,997.00
    String second = previewId(symbol, "buy", "market", "19", null); // 1,901.90 fits
    // The cash changes between the preview and the confirmation (e.g. a transfer out).
    jdbc.sql("UPDATE cash_account SET available = available - 100 WHERE id = :a").param("a", client.cashAccountId()).update();
    confirmIt(second).andExpect(jsonPath("$.outcome").value("rejected")).andExpect(jsonPath("$.reason").value("insufficient-funds"));
  }

  @Test
  void an_open_buy_reserves_its_total_from_the_buying_power() throws Exception {
    String id = previewId("VWCE", "buy", "market", "5", null); // 642.00 + 1.50 = 643.50
    confirmIt(id).andExpect(jsonPath("$.outcome").value("accepted"));
    mvc.perform(get("/api/finance/cash-account")).andExpect(jsonPath("$.available.amount").value(4356.5));
  }

  @Test
  void consent_is_not_needed_when_the_bank_does_not_ask_for_it() throws Exception {
    String id = previewId("VWCE", "buy", "market", "1", null);
    confirmIt(id).andExpect(jsonPath("$.outcome").value("accepted"));
  }

  @Test
  void confirming_re_checks_the_position() throws Exception {
    TestData.givePosition(jdbc, client, "BRIT", "10");
    String id = previewId("BRIT", "sell", "market", "10", null);
    jdbc.sql("UPDATE position SET quantity = 5 WHERE client_id = :c AND symbol = 'BRIT'").param("c", client.id()).update();
    confirmIt(id).andExpect(jsonPath("$.outcome").value("rejected")).andExpect(jsonPath("$.reason").value("position-exceeded"));
  }

  @Test
  void an_expired_preview_still_says_expired_after_a_new_one_is_created() throws Exception {
    String old = previewId("VWCE", "buy", "market", "1", null);
    clock.advance(Duration.ofMinutes(4));
    String fresh = previewId("VWCE", "buy", "market", "2", null);
    mvc.perform(get("/api/finance/orders/previews/" + old)).andExpect(status().isGone());
    mvc.perform(get("/api/finance/orders/previews/pending")).andExpect(jsonPath("$.previewId").value(fresh));
  }

  @Test
  void two_previews_created_at_once_leave_exactly_one_pending() throws Exception {
    int n = 4;
    CountDownLatch start = new CountDownLatch(1);
    String owner = client.id();
    String account = client.cashAccountId();
    Callable<Integer> create = () -> {
      TestClient.use(owner);
      start.await();
      try {
        return mvc.perform(post("/api/finance/orders/previews").contentType(MediaType.APPLICATION_JSON)
                .content(draft("VWCE", "buy", "market", "1", null, account)))
            .andReturn().getResponse().getStatus();
      } finally {
        TestClient.reset();
      }
    };
    List<Integer> statuses = new ArrayList<>();
    try (ExecutorService pool = Executors.newFixedThreadPool(n)) {
      List<Future<Integer>> futures = new ArrayList<>();
      for (int i = 0; i < n; i++) {
        futures.add(pool.submit(create));
      }
      start.countDown();
      for (Future<Integer> f : futures) {
        statuses.add(f.get());
      }
    }
    assertThat(statuses).containsOnly(200);
    assertThat(jdbc.sql("SELECT COUNT(*) FROM order_preview WHERE client_id = :c AND status = 'PENDING'")
        .param("c", client.id()).query(Integer.class).single()).isEqualTo(1);
  }
}
