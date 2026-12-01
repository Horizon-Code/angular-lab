package dev.horizoncode.financebff.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.CurrencyConversionException;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import dev.horizoncode.financebff.domain.order.BuyingPower;
import dev.horizoncode.financebff.domain.order.Fees;
import dev.horizoncode.financebff.domain.order.OrderDraft;
import dev.horizoncode.financebff.domain.order.OrderIssue;
import dev.horizoncode.financebff.domain.order.OrderPricing;
import dev.horizoncode.financebff.domain.order.OrderSide;
import dev.horizoncode.financebff.domain.order.OrderType;
import dev.horizoncode.financebff.domain.order.OrderValidation;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.Named;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Runs the shared reference cases ({@code contracts/finance/reference-cases.json}, at the repo
 * root). The TypeScript domain runs the same file: change a rule on one side only and CI fails.
 */
class ReferenceCasesTest {

  private static final Path FILE = Path.of("../../contracts/finance/reference-cases.json");
  private static final JsonNode CASES = load();

  private static JsonNode load() {
    try {
      return JsonMapper.builder().build().readTree(Files.readString(FILE));
    } catch (IOException e) {
      throw new IllegalStateException("Cannot read " + FILE.toAbsolutePath(), e);
    }
  }

  private static Stream<Named<JsonNode>> section(String name) {
    JsonNode list = CASES.get(name);
    return IntStream.range(0, list.size())
        .mapToObj(list::get)
        .map(c -> Named.of(c.get("name").asString(), c));
  }

  static Stream<Named<JsonNode>> round2() {
    return section("round2");
  }

  static Stream<Named<JsonNode>> convert() {
    return section("convert");
  }

  static Stream<Named<JsonNode>> orderFee() {
    return section("orderFee");
  }

  static Stream<Named<JsonNode>> priceOrder() {
    return section("priceOrder");
  }

  static Stream<Named<JsonNode>> validateOrder() {
    return section("validateOrder");
  }

  static Stream<Named<JsonNode>> buyingPower() {
    return section("buyingPower");
  }

  @ParameterizedTest
  @MethodSource
  void round2(JsonNode c) {
    Money rounded = Money.of(c.get("amount").asString(), Currency.EUR).round2();
    assertSameNumber(rounded.amount(), c.get("expected").asString());
  }

  @ParameterizedTest
  @MethodSource
  void convert(JsonNode c) {
    Money value = Money.of(c.get("amount").asString(), currency(c.get("currency")));
    Currency target = currency(c.get("target"));
    RateTable rates = rates(c.get("rates"));

    if (c.has("error")) {
      assertThatThrownBy(() -> rates.convert(value, target))
          .isInstanceOf(CurrencyConversionException.class);
      return;
    }
    Money converted = rates.convert(value, target).round2();
    assertThat(converted.currency()).isEqualTo(target);
    assertSameNumber(converted.amount(), c.get("expected").asString());
  }

  @ParameterizedTest
  @MethodSource
  void orderFee(JsonNode c) {
    Money value = Money.of(c.get("value").asString(), currency(c.get("currency")));
    if (c.has("error")) {
      assertThatThrownBy(() -> Fees.orderFee(value)).isInstanceOf(IllegalArgumentException.class);
      return;
    }
    assertSameNumber(Fees.orderFee(value).amount(), c.get("expected").asString());
  }

  @ParameterizedTest
  @MethodSource
  void priceOrder(JsonNode c) {
    JsonNode i = c.get("instrument");
    JsonNode d = c.get("draft");
    OrderDraft draft =
        new OrderDraft(
            OrderSide.valueOf(d.get("side").asString().toUpperCase(Locale.ROOT)),
            OrderType.valueOf(d.get("type").asString().toUpperCase(Locale.ROOT)),
            decimal(d, "quantity"),
            decimal(d, "price"),
            new BigDecimal("0.000001"),
            null);
    OrderPricing.Priced priced =
        OrderPricing.price(
            new BigDecimal(i.get("price").asString()),
            currency(i.get("currency")),
            draft,
            currency(c.get("accountCurrency")),
            rates(c.get("rates")));

    JsonNode e = c.get("expected");
    assertSameNumber(priced.value().amount(), e.get("value").asString());
    assertSameNumber(priced.fees().amount(), e.get("fees").asString());
    assertSameNumber(priced.estimatedTotal().amount(), e.get("estimatedTotal").asString());
    if (e.has("fxRate")) {
      assertSameNumber(priced.fxRate(), e.get("fxRate").asString());
    } else {
      assertThat(priced.fxRate()).isNull();
    }
  }

  @ParameterizedTest
  @MethodSource
  void validateOrder(JsonNode c) {
    JsonNode d = c.get("draft");
    OrderDraft draft =
        new OrderDraft(
            OrderSide.valueOf(d.get("side").asString().toUpperCase(Locale.ROOT)),
            OrderType.valueOf(d.get("type").asString().toUpperCase(Locale.ROOT)),
            decimal(d, "quantity"),
            decimal(d, "price"),
            decimal(d, "tickSize"),
            decimal(d, "availablePosition"));

    List<String> expected = new ArrayList<>();
    JsonNode e = c.get("expected");
    for (int i = 0; i < e.size(); i++) {
      expected.add(e.get(i).asString());
    }
    assertThat(OrderValidation.validate(draft).stream().map(OrderIssue::code).toList())
        .isEqualTo(expected);
  }

  @ParameterizedTest
  @MethodSource
  void buyingPower(JsonNode c) {
    BuyingPower.Check check =
        BuyingPower.check(money(c.get("estimatedCost")), money(c.get("available")), rates(c.get("rates")));
    JsonNode expected = c.get("expected");

    switch (check) {
      case BuyingPower.Enough(Money remaining) -> {
        assertThat(expected.get("kind").asString()).isEqualTo("enough");
        assertSameNumber(remaining.amount(), expected.get("amount").asString());
      }
      case BuyingPower.Insufficient(Money shortfall) -> {
        assertThat(expected.get("kind").asString()).isEqualTo("warning-insufficient");
        assertSameNumber(shortfall.amount(), expected.get("amount").asString());
      }
    }
  }

  private static void assertSameNumber(BigDecimal actual, String expected) {
    assertThat(actual).isEqualByComparingTo(new BigDecimal(expected));
  }

  private static Currency currency(JsonNode code) {
    return Currency.fromCode(code.asString()).orElseThrow();
  }

  private static Money money(JsonNode m) {
    return Money.of(m.get("amount").asString(), currency(m.get("currency")));
  }

  private static BigDecimal decimal(JsonNode node, String field) {
    return node.has(field) ? new BigDecimal(node.get(field).asString()) : null;
  }

  private static RateTable rates(JsonNode node) {
    Map<String, BigDecimal> map = new LinkedHashMap<>();
    for (String key : node.propertyNames()) {
      map.put(key, new BigDecimal(node.get(key).asString()));
    }
    return RateTable.of(map);
  }
}
