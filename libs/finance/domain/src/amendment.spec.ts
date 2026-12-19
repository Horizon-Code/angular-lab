import { describe, expect, it } from 'vitest';
import { AmendableOrder, canChangePrice, checkAmendment, editableQuantity, isPartlyExecuted } from './amendment';
import { priceIssue, quantityIssue } from './order';

const openLimit: AmendableOrder = { type: 'limit', quantity: 10, executedQuantity: 0, remainingQuantity: 10, price: 120.5 };
const openStop: AmendableOrder = { type: 'stop', quantity: 4, executedQuantity: 0, remainingQuantity: 4, price: 99 };
const openMarket: AmendableOrder = { type: 'market', quantity: 3, executedQuantity: 0, remainingQuantity: 3 };
const partlyLimit: AmendableOrder = { type: 'limit', quantity: 10, executedQuantity: 5, remainingQuantity: 5, price: 120.5 };

describe('what may change (BO-4, domain rule 5)', () => {
  it('BO-4: an open limit or stop order can change its price; a market or partly executed order cannot', () => {
    expect(canChangePrice(openLimit)).toBe(true);
    expect(canChangePrice(openStop)).toBe(true);
    expect(canChangePrice(openMarket)).toBe(false);
    expect(canChangePrice(partlyLimit)).toBe(false);
  });

  it('BO-4: the client edits the total of an open order and only the remaining quantity of a partly executed one', () => {
    expect(isPartlyExecuted(openLimit)).toBe(false);
    expect(editableQuantity(openLimit)).toBe(10);
    expect(isPartlyExecuted(partlyLimit)).toBe(true);
    expect(editableQuantity(partlyLimit)).toBe(5);
  });

  it('BO-4: the remaining quantity is the server\'s, not recomputed from the total', () => {
    expect(editableQuantity({ ...partlyLimit, executedQuantity: 4, remainingQuantity: 3 })).toBe(3);
  });
});

describe('checkAmendment — the checks the app makes before saving (BO-5)', () => {
  it('BO-4: sends the new total quantity and the changed price of an open limit order', () => {
    expect(checkAmendment(openLimit, { quantity: 12, price: 118 })).toEqual({ kind: 'ok', amendment: { quantity: 12, price: 118 } });
  });

  it('BO-4: leaves the price out when only the quantity changed', () => {
    expect(checkAmendment(openLimit, { quantity: 12, price: 120.5 })).toEqual({ kind: 'ok', amendment: { quantity: 12 } });
  });

  it('BO-4: a price change alone sends the unchanged total and the new price', () => {
    expect(checkAmendment(openStop, { quantity: 4, price: 98.5 })).toEqual({ kind: 'ok', amendment: { quantity: 4, price: 98.5 } });
  });

  it('BO-4: a partly executed order sends executed + remaining typed, and never a price', () => {
    expect(checkAmendment(partlyLimit, { quantity: 3, price: 50 })).toEqual({ kind: 'ok', amendment: { quantity: 8 } });
  });

  it('BO-4: a market order sends only the quantity', () => {
    expect(checkAmendment(openMarket, { quantity: 5 })).toEqual({ kind: 'ok', amendment: { quantity: 5 } });
  });

  it('BO-5: rejects an empty, zero or negative quantity', () => {
    for (const quantity of [null, 0, -2]) {
      expect(checkAmendment(openLimit, { quantity, price: 120.5 })).toEqual({ kind: 'blocked', quantity: 'quantity-not-positive', price: null, nothingChanged: false });
    }
  });

  it('BO-5: rejects a quantity that is not a whole number of shares', () => {
    expect(checkAmendment(openLimit, { quantity: 2.5, price: 120.5 })).toMatchObject({ kind: 'blocked', quantity: 'quantity-not-whole' });
    expect(checkAmendment(partlyLimit, { quantity: 0.5 })).toMatchObject({ kind: 'blocked', quantity: 'quantity-not-whole' });
  });

  it('BO-5: rejects an empty price on an open limit or stop order', () => {
    expect(checkAmendment(openLimit, { quantity: 10, price: null })).toEqual({ kind: 'blocked', quantity: null, price: 'price-required', nothingChanged: false });
    expect(checkAmendment(openStop, { quantity: 4 })).toMatchObject({ kind: 'blocked', price: 'price-required' });
  });

  it('BO-5: rejects a price of zero or below', () => {
    expect(checkAmendment(openLimit, { quantity: 10, price: 0 })).toMatchObject({ kind: 'blocked', price: 'price-not-positive' });
    expect(checkAmendment(openLimit, { quantity: 10, price: -1 })).toMatchObject({ kind: 'blocked', price: 'price-not-positive' });
  });

  it('BO-5: reports a quantity and a price issue together', () => {
    expect(checkAmendment(openLimit, { quantity: 0, price: 0 })).toEqual({
      kind: 'blocked',
      quantity: 'quantity-not-positive',
      price: 'price-not-positive',
      nothingChanged: false,
    });
  });

  it('BO-5: does not check the price of a partly executed or market order (it cannot change)', () => {
    expect(checkAmendment(partlyLimit, { quantity: 4, price: null })).toEqual({ kind: 'ok', amendment: { quantity: 9 } });
    expect(checkAmendment(openMarket, { quantity: 2, price: 0 })).toEqual({ kind: 'ok', amendment: { quantity: 2 } });
  });

  it('BO-5: blocks a save that changes nothing', () => {
    const nothing = { kind: 'blocked', quantity: null, price: null, nothingChanged: true };
    expect(checkAmendment(openLimit, { quantity: 10, price: 120.5 })).toEqual(nothing);
    expect(checkAmendment(partlyLimit, { quantity: 5 })).toEqual(nothing);
    expect(checkAmendment(openMarket, { quantity: 3 })).toEqual(nothing);
  });

  it('BO-5: does not check tick size, buying power or position (the server decides)', () => {
    // 120.333 is off any usual tick and 1,000,000 shares exceeds any position: the server answers.
    expect(checkAmendment(openLimit, { quantity: 1_000_000, price: 120.333 })).toEqual({ kind: 'ok', amendment: { quantity: 1_000_000, price: 120.333 } });
  });
});

describe('quantity and price rules shared with the ticket', () => {
  it('BO-5: the quantity is a whole number greater than zero', () => {
    expect(quantityIssue(undefined)).toBe('quantity-not-positive');
    expect(quantityIssue(Number.NaN)).toBe('quantity-not-positive');
    expect(quantityIssue(1.5)).toBe('quantity-not-whole');
    expect(quantityIssue(3)).toBeNull();
  });

  it('BO-5: the price is present and greater than zero', () => {
    expect(priceIssue(undefined)).toBe('price-required');
    expect(priceIssue(Number.NaN)).toBe('price-not-positive');
    expect(priceIssue(0.01)).toBeNull();
  });
});
