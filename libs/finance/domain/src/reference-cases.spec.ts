import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  checkBuyingPower,
  convert,
  Currency,
  CurrencyConversionError,
  MajorCurrency,
  money,
  type OrderDraft,
  orderFee,
  RateTable,
  round2,
} from './index';
import { validateOrder } from './order';

/**
 * Runs the shared reference cases (contracts/finance/reference-cases.json).
 * The Java domain runs the same file: a rule changed on one side only breaks CI.
 */
const cases = JSON.parse(readFileSync('contracts/finance/reference-cases.json', 'utf8')) as ReferenceCases;

interface ReferenceCases {
  round2: { name: string; amount: string; expected: string }[];
  convert: { name: string; amount: string; currency: Currency; target: MajorCurrency; rates: Record<string, string>; expected?: string; error?: 'no-rate' }[];
  orderFee: { name: string; value: string; currency: Currency; expected: string }[];
  validateOrder: { name: string; draft: Record<string, string>; expected: string[] }[];
  buyingPower: {
    name: string;
    estimatedCost: { amount: string; currency: Currency };
    available: { amount: string; currency: Currency };
    rates: Record<string, string>;
    expected: { kind: 'enough' | 'warning-insufficient'; amount: string };
  }[];
}

const rates = (r: Record<string, string>): RateTable => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as RateTable;
const opt = (v: string | undefined) => (v === undefined ? undefined : Number(v));

describe('shared reference cases — round2', () => {
  it.each(cases.round2)('$name', ({ amount, expected }) => {
    expect(round2(money(Number(amount), 'EUR')).amount).toBe(Number(expected));
  });
});

describe('shared reference cases — convert', () => {
  it.each(cases.convert)('$name', (c) => {
    const run = () => round2(convert(money(Number(c.amount), c.currency), c.target, rates(c.rates)));
    if (c.error === 'no-rate') {
      expect(run).toThrow(CurrencyConversionError);
    } else {
      expect(run()).toEqual(money(Number(c.expected), c.target));
    }
  });
});

describe('shared reference cases — orderFee', () => {
  it.each(cases.orderFee)('$name', ({ value, currency, expected }) => {
    expect(orderFee(money(Number(value), currency))).toEqual(money(Number(expected), currency));
  });
});

describe('shared reference cases — validateOrder', () => {
  it.each(cases.validateOrder)('$name', ({ draft, expected }) => {
    const order: OrderDraft = {
      side: draft['side'] as OrderDraft['side'],
      type: draft['type'] as OrderDraft['type'],
      quantity: Number(draft['quantity']),
      price: opt(draft['price']),
      tickSize: Number(draft['tickSize']),
      availablePosition: opt(draft['availablePosition']),
    };
    expect([...validateOrder(order)]).toEqual(expected);
  });
});

describe('shared reference cases — buyingPower', () => {
  it.each(cases.buyingPower)('$name', (c) => {
    const result = checkBuyingPower({
      estimatedCost: money(Number(c.estimatedCost.amount), c.estimatedCost.currency),
      available: money(Number(c.available.amount), c.available.currency),
      rates: rates(c.rates),
    });
    const amount = result.kind === 'enough' ? result.remaining : result.shortfall;
    expect(result.kind).toBe(c.expected.kind);
    expect(amount.amount).toBe(Number(c.expected.amount));
  });
});
