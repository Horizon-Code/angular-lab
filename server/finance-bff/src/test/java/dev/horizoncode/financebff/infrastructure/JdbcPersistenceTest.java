package dev.horizoncode.financebff.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import dev.horizoncode.financebff.application.PlaceOrder;
import dev.horizoncode.financebff.application.PreviewOrder;
import dev.horizoncode.financebff.application.PreviewStorePort;
import dev.horizoncode.financebff.application.ReferenceDataPort;
import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.support.IntegrationTest;
import dev.horizoncode.financebff.support.TestData;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

/** The PostgreSQL adapters against a real database (Testcontainers), migrated by Flyway. */
@IntegrationTest
class JdbcPersistenceTest {

  @Autowired PreviewStorePort previews;
  @Autowired ReferenceDataPort referenceData;
  @Autowired JdbcClient jdbc;

  private static PreviewStorePort.NewPreview newPreview(String symbol, OrderSide side, String quantity, String cashAccount, String total) {
    Instant now = Instant.now();
    Money t = Money.of(total, Currency.EUR);
    return new PreviewStorePort.NewPreview(
        new PreviewOrder.Command(symbol, side, OrderType.MARKET, new BigDecimal(quantity), null, cashAccount),
        t, Money.of("1.50", Currency.EUR), t, null, false, now, now.plusSeconds(180));
  }

  @Test
  void flyway_loads_the_demo_data_with_exact_decimals() {
    List<Instrument> instruments = referenceData.instruments("someone-without-positions");
    assertThat(instruments).extracting(Instrument::symbol).contains("VWCE", "ACME", "BRIT");
    assertThat(instruments).filteredOn(i -> i.symbol().equals("VWCE")).first().extracting(Instrument::price)
        .satisfies(p -> assertThat(p).isEqualByComparingTo("128.40"));
    assertThat(instruments).allSatisfy(i -> assertThat(i.held()).isZero());
  }

  @Test
  void a_preview_is_invisible_to_another_client() {
    TestData.Client client = TestData.newClient(jdbc, "1000");
    PreviewStorePort.StoredPreview stored = previews.create(client.id(), newPreview("VWCE", OrderSide.BUY, "1", client.cashAccountId(), "129.90"));

    assertThat(stored.id()).startsWith("pv_").isNotEqualTo("pending");
    assertThat(previews.find(client.id(), stored.id())).isPresent();
    assertThat(previews.find("another-client", stored.id())).isEmpty();
    assertThat(previews.pending("another-client", Instant.now())).isEmpty();
  }

  @Test
  void a_new_preview_replaces_the_pending_one() {
    TestData.Client client = TestData.newClient(jdbc, "1000");
    PreviewStorePort.StoredPreview first = previews.create(client.id(), newPreview("VWCE", OrderSide.BUY, "1", client.cashAccountId(), "129.90"));
    PreviewStorePort.StoredPreview second = previews.create(client.id(), newPreview("VWCE", OrderSide.BUY, "2", client.cashAccountId(), "258.30"));

    assertThat(previews.find(client.id(), first.id()).orElseThrow().status()).isEqualTo(PreviewStorePort.Status.REPLACED);
    assertThat(previews.pending(client.id(), Instant.now()).orElseThrow().id()).isEqualTo(second.id());
  }

  @Test
  void order_ids_keep_growing_past_six_digits() {
    TestData.Client client = TestData.newClient(jdbc, "1000");
    jdbc.sql("SELECT setval('client_order_seq', 999999)").query(Long.class).single();
    PreviewStorePort.StoredPreview stored = previews.create(client.id(), newPreview("VWCE", OrderSide.BUY, "1", client.cashAccountId(), "129.90"));
    assertThat(previews.recordOrder(stored, PlaceOrder.Status.OPEN, stored.estimatedTotal(), Instant.now())).isEqualTo("ORD-1000000");
  }

  @Test
  void a_client_without_a_cash_account_has_no_default() {
    assertThat(referenceData.defaultCashAccount("brand-new-client")).isEmpty();
  }

  @Test
  void open_buys_reserve_cash_and_open_sells_reduce_what_can_be_sold() {
    TestData.Client client = TestData.newClient(jdbc, "1000");
    TestData.givePosition(jdbc, client, "BRIT", "40");

    PreviewStorePort.StoredPreview buy = previews.create(client.id(), newPreview("VWCE", OrderSide.BUY, "2", client.cashAccountId(), "258.30"));
    previews.recordOrder(buy, PlaceOrder.Status.OPEN, buy.estimatedTotal(), Instant.now());
    PreviewStorePort.StoredPreview sell = previews.create(client.id(), newPreview("BRIT", OrderSide.SELL, "10", client.cashAccountId(), "145.67"));
    previews.recordOrder(sell, PlaceOrder.Status.OPEN, sell.estimatedTotal(), Instant.now());

    assertThat(referenceData.defaultCashAccount(client.id()).orElseThrow().available().amount()).isEqualByComparingTo("741.70");
    assertThat(referenceData.instrument(client.id(), "BRIT").orElseThrow().held()).isEqualByComparingTo("30");
  }

  @Test
  void an_executed_buy_no_longer_reserves_cash() {
    TestData.Client client = TestData.newClient(jdbc, "1000");
    PreviewStorePort.StoredPreview buy = previews.create(client.id(), newPreview("VWCE", OrderSide.BUY, "2", client.cashAccountId(), "258.30"));
    previews.recordOrder(buy, PlaceOrder.Status.EXECUTED, buy.estimatedTotal(), Instant.now());

    assertThat(referenceData.defaultCashAccount(client.id()).orElseThrow().available().amount()).isEqualByComparingTo("1000");
  }
}
