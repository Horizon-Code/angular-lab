import { isMinorCurrency, Money, money, round2 } from './money';

/** Fee schedule: 0.1 % of the order value, minimum 1.50, in the currency of the value (the cash account's). */
export const FEE_RATE = 0.001;
export const MIN_FEE = 1.5;

/**
 * Fee for an order of `value`. The same rule the server applies (see
 * contracts/finance/reference-cases.json); the bank's preview is final.
 * Never in minor units: a 1.50 minimum in pence would be 0.015 GBP.
 */
export function orderFee(value: Money): Money {
  if (isMinorCurrency(value.currency)) {
    throw new RangeError(`Fees are charged in a major currency, not ${value.currency}`);
  }
  return round2(money(Math.max(MIN_FEE, value.amount * FEE_RATE), value.currency));
}
