package dev.horizoncode.financebff.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.PreviewStorePort;
import dev.horizoncode.financebff.application.ReferenceDataPort;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.support.IntegrationTest;
import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

/** The PostgreSQL adapters against a real database (Testcontainers), migrated by Flyway. */
@IntegrationTest
class JdbcPersistenceTest {

  private static final String CLIENT = "demo-client";

  @Autowired PreviewStorePort previews;
  @Autowired ReferenceDataPort referenceData;
  @Autowired JdbcClient jdbc;

  private static PreviewOrder.Command command(String symbol, OrderSide side, String quantity) {
    return new PreviewOrder.Command(symbol, side, OrderType.MARKET, new BigDecimal(quantity), null, "cash-eur-1");
  }

  @Test
  void flyway_loads_the_demo_data_with_exact_decimals() {
    List<Instrument> instruments = referenceData.instruments("someone-without-positions");
    assertThat(instruments).extracting(Instrument::symbol).containsExactly("VWCE", "ACME", "BRIT");
    assertThat(instruments.getFirst().price()).isEqualByComparingTo("128.40");
    assertThat(instruments).allSatisfy(i -> assertThat(i.held()).isZero());
  }

  @Test
  void order_ids_keep_growing_past_six_digits() {
    jdbc.sql("SELECT setval('client_order_seq', 999999)").query(Long.class).single();
    String orderId = previews.recordOnce(previews.save(CLIENT, command("VWCE", OrderSide.BUY, "1")), PlaceOrder.Status.OPEN).orderId();
    assertThat(orderId).isEqualTo("ORD-1000000");
  }

  @Test
  void a_client_without_a_cash_account_has_no_default() {
    assertThat(referenceData.defaultCashAccount("brand-new-client")).isEmpty();
  }

  @Test
  void a_preview_is_invisible_to_another_client() {
    PreviewStorePort.StoredPreview stored = previews.save(CLIENT, command("VWCE", OrderSide.BUY, "1"));

    assertThat(previews.find(CLIENT, stored.id())).isPresent();
    assertThat(previews.find("another-client", stored.id())).isEmpty();
  }

  @Test
  void two_concurrent_confirmations_record_one_order() throws Exception {
    PreviewStorePort.StoredPreview stored = previews.save(CLIENT, command("ACME", OrderSide.BUY, "1"));
    Callable<String> confirm = () -> previews.recordOnce(stored, PlaceOrder.Status.OPEN).orderId();

    try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
      Future<String> first = pool.submit(confirm);
      Future<String> second = pool.submit(confirm);
      assertThat(first.get()).isEqualTo(second.get());
    }
    Integer rows =
        jdbc.sql("SELECT COUNT(*) FROM client_order WHERE preview_id = :id").param("id", stored.id()).query(Integer.class).single();
    assertThat(rows).isEqualTo(1);
  }

  @Test
  void open_sell_orders_reduce_what_the_client_can_sell() {
    String client = "seller-" + System.nanoTime();
    jdbc.sql("INSERT INTO cash_account (id, client_id, name, currency, available, is_default) VALUES (:id, :c, 'Test', 'EUR', 100, TRUE)")
        .param("id", "cash-" + client)
        .param("c", client)
        .update();
    jdbc.sql("INSERT INTO position (client_id, symbol, quantity) VALUES (:c, 'BRIT', 40)").param("c", client).update();
    PreviewOrder.Command sell =
        new PreviewOrder.Command("BRIT", OrderSide.SELL, OrderType.MARKET, new BigDecimal("10"), null, "cash-" + client);

    previews.recordOnce(previews.save(client, sell), PlaceOrder.Status.OPEN);

    assertThat(referenceData.instrument(client, "BRIT").orElseThrow().held()).isEqualByComparingTo("30");
  }
}
