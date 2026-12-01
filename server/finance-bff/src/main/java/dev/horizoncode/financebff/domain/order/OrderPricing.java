package dev.horizoncode.financebff.domain.order;

import dev.horizoncode.financebff.domain.catalog.Instrument;
import dev.horizoncode.financebff.domain.money.Currency;
import dev.horizoncode.financebff.domain.money.Money;
import dev.horizoncode.financebff.domain.money.RateTable;
import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Prices an order in the cash account's currency. Same rule as the frontend's {@code priceOrder},
 * pinned by the shared reference cases:
 *
 * <ol>
 *   <li>value = unit price (limit/stop price, or last price at market) × quantity, converted and
 *       rounded to 2 decimals — the value the client sees;
 *   <li>fee on that rounded value;
 *   <li>total = value + fee for a buy, value − fee for a sell;
 *   <li>fxRate = 1 unit of the trading currency's <em>major</em> currency (GBP for GBp) in the
 *       account currency, 6 decimals; absent when they match.
 * </ol>
 */
public final class OrderPricing {

  private OrderPricing() {}

  public record Priced(Money value, Money fees, Money estimatedTotal, BigDecimal fxRate) {}

  public static Priced price(Instrument instrument, OrderDraft draft, Currency accountCurrency, RateTable rates) {
    return price(instrument.price(), instrument.currency(), draft, accountCurrency, rates);
  }

  public static Priced price(
      BigDecimal lastPrice, Currency tradingCurrency, OrderDraft draft, Currency accountCurrency, RateTable rates) {
    BigDecimal unitPrice = draft.type() == OrderType.MARKET || draft.price() == null ? lastPrice : draft.price();
    Money value =
        rates.convert(Money.of(unitPrice.multiply(draft.quantity()), tradingCurrency), accountCurrency).round2();
    Money fees = Fees.orderFee(value);
    Money total = draft.side() == OrderSide.BUY ? value.plus(fees) : value.minus(fees);

    BigDecimal fxRate = null;
    Currency tradingMajor = tradingCurrency.major();
    if (tradingMajor != accountCurrency) {
      fxRate =
          rates.convert(Money.of(BigDecimal.ONE, tradingMajor), accountCurrency)
              .amount()
              .setScale(6, RoundingMode.HALF_UP)
              .stripTrailingZeros();
    }
    return new Priced(value, fees, total.round2(), fxRate);
  }
}
