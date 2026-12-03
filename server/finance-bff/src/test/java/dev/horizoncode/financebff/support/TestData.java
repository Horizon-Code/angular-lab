package dev.horizoncode.financebff.support;

import java.math.BigDecimal;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Inserts isolated test clients and instruments, so tests never share cash, positions or prices. */
public final class TestData {

  private static final AtomicLong SEQ = new AtomicLong();

  private TestData() {}

  public record Client(String id, String cashAccountId) {}

  /** A new client with a default EUR cash account of {@code cash}. */
  public static Client newClient(JdbcClient jdbc, String cash) {
    long n = SEQ.incrementAndGet();
    String id = "client-" + n + "-" + System.nanoTime();
    String account = "cash-" + n + "-" + (System.nanoTime() % 100000);
    jdbc.sql("INSERT INTO cash_account (id, client_id, name, currency, available, is_default) VALUES (:a, :c, 'Test account', 'EUR', :cash, TRUE)")
        .param("a", account)
        .param("c", id)
        .param("cash", new BigDecimal(cash))
        .update();
    return new Client(id, account);
  }

  public static void givePosition(JdbcClient jdbc, Client client, String symbol, String quantity) {
    jdbc.sql("INSERT INTO position (client_id, symbol, quantity) VALUES (:c, :s, :q)")
        .param("c", client.id())
        .param("s", symbol)
        .param("q", new BigDecimal(quantity))
        .update();
  }

  /** A new EUR instrument only this test uses (tick 0.01). */
  public static String newInstrument(JdbcClient jdbc, String price) {
    String symbol = "T" + SEQ.incrementAndGet();
    jdbc.sql("INSERT INTO instrument (symbol, name, price, currency, tick_size, display_order) VALUES (:s, :n, :p, 'EUR', 0.01, 999)")
        .param("s", symbol)
        .param("n", "Test instrument " + symbol)
        .param("p", new BigDecimal(price))
        .update();
    return symbol;
  }

  public static void setPrice(JdbcClient jdbc, String symbol, String price) {
    jdbc.sql("UPDATE instrument SET price = :p WHERE symbol = :s").param("p", new BigDecimal(price)).param("s", symbol).update();
  }

  public static String draft(String symbol, String side, String type, String quantity, String price, String cashAccountId) {
    String priceField = price == null ? "" : ", \"price\": " + price;
    return """
        {"symbol": "%s", "side": "%s", "type": "%s", "quantity": %s%s, "cashAccountId": "%s"}"""
        .formatted(symbol, side, type, quantity, priceField, cashAccountId);
  }

  public static String confirm(String previewId, boolean consentAccepted) {
    return "{\"previewId\": \"%s\", \"consentAccepted\": %s}".formatted(previewId, consentAccepted);
  }
}
