package dev.horizoncode.financebff.domain.order;

import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Prices an order in the cash account's currency: value, fee, estimated total and, when the
 * instrument trades in another currency, the rate used (1 unit of the trading currency).
 */
public final class OrderPricing {

  private OrderPricing() {}

  public record Priced(Money value, Money fees, Money estimatedTotal, BigDecimal fxRate) {}

  public static Priced price(
      Instrument instrument, OrderDraft draft, Currency accountCurrency, RateTable rates) {
    BigDecimal unitPrice =
        draft.type() == OrderType.MARKET || draft.price() == null ? instrument.price() : draft.price();
    Money value =
        rates.convert(Money.of(unitPrice.multiply(draft.quantity()), instrument.currency()), accountCurrency);
    Money fees = Fees.orderFee(value);
    Money total = draft.side() == OrderSide.BUY ? value.plus(fees) : value.minus(fees);

    BigDecimal fxRate = null;
    if (instrument.currency() != accountCurrency) {
      fxRate =
          rates.convert(Money.of(BigDecimal.ONE, instrument.currency()), accountCurrency)
              .amount()
              .setScale(6, RoundingMode.HALF_UP)
              .stripTrailingZeros();
    }
    return new Priced(value.round2(), fees, total.round2(), fxRate);
  }
}
