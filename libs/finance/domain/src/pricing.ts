import { orderFee } from './fees';
import { convert, MajorCurrency, majorOf, Money, money, RateTable, round2, roundTo } from './money';
import { OrderSide, OrderType } from './order';

export interface PricingInput {
  readonly instrument: { readonly price: number; readonly currency: Money['currency'] };
  readonly draft: { readonly side: OrderSide; readonly type: OrderType; readonly quantity: number; readonly price?: number };
  readonly accountCurrency: MajorCurrency;
  readonly rates: RateTable;
}

export interface PricedOrder {
  /** Order value in the account currency, rounded as shown to the client. */
  readonly value: Money;
  /** Fee on the value the client sees. */
  readonly fees: Money;
  /** Buy: value + fees (what you pay). Sell: value − fees (what you receive). */
  readonly estimatedTotal: Money;
  /** 1 unit of the trading currency's major currency (GBP for GBp) in the account currency, 6 decimals. Absent when they match. */
  readonly fxRate?: number;
}

/**
 * Prices an order in the cash account's currency. Same rule as the server's
 * `OrderPricing`, pinned by the shared reference cases. The frontend uses it to
 * estimate; the bank's preview is what counts.
 */
export function priceOrder({ instrument, draft, accountCurrency, rates }: PricingInput): PricedOrder {
  const unitPrice = draft.type === 'market' || draft.price === undefined ? instrument.price : draft.price;
  const value = round2(convert(money(unitPrice * draft.quantity, instrument.currency), accountCurrency, rates));
  const fees = orderFee(value);
  const sign = draft.side === 'buy' ? 1 : -1;
  const estimatedTotal = round2(money(value.amount + sign * fees.amount, accountCurrency));

  const tradingMajor = majorOf(instrument.currency);
  if (tradingMajor === accountCurrency) {
    return { value, fees, estimatedTotal };
  }
  const fxRate = roundTo(convert(money(1, tradingMajor), accountCurrency, rates).amount, 6);
  return { value, fees, estimatedTotal, fxRate };
}
