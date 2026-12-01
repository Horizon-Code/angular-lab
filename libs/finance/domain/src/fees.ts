import { Money, money, round2 } from './money';

/** Fee schedule: 0.1 % of the order value, minimum 1.50, in the currency of the value (the cash account's). */
export const FEE_RATE = 0.001;
export const MIN_FEE = 1.5;

/**
 * Estimated fee for an order of `value`. The bank's preview is final; this is
 * the same rule the server applies (see contracts/finance/reference-cases.json).
 */
export function orderFee(value: Money): Money {
  return round2(money(Math.max(MIN_FEE, value.amount * FEE_RATE), value.currency));
}
