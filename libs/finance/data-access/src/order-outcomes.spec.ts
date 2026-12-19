import { describe, expect, it } from 'vitest';
import type { Order } from './contract';
import { cancellationProblem, modificationProblem, orderReadProblem } from './order-outcomes';

const order: Order = {
  orderId: 'ORD-000042',
  symbol: 'VWCE',
  instrumentName: 'Global equity ETF (EUR)',
  side: 'buy',
  type: 'limit',
  quantity: 10,
  executedQuantity: 0,
  remainingQuantity: 10,
  price: 120.5,
  tradingCurrency: 'EUR',
  status: 'open',
  changeable: true,
  estimatedTotal: { amount: 1214.82, currency: 'EUR' },
  feesCharged: { amount: 0, currency: 'EUR' },
  version: 3,
  createdAt: '2026-12-19T21:18:00Z',
  updatedAt: '2026-12-19T21:18:00Z',
};
const cancelled: Order = { ...order, status: 'cancelled', changeable: false, remainingQuantity: 0, version: 4 };

describe('orderReadProblem — reading an order by reference', () => {
  it('BO-13: 404 and 400 both read as "not found"', () => {
    expect(orderReadProblem(404)).toEqual({ kind: 'not-found' });
    expect(orderReadProblem(400)).toEqual({ kind: 'not-found' });
  });

  it('BO-2, BO-12: server errors, network failures and timeouts (status 0) read as a failure to retry', () => {
    expect(orderReadProblem(500)).toEqual({ kind: 'failed' });
    expect(orderReadProblem(0)).toEqual({ kind: 'failed' });
  });
});

describe('modificationProblem — the answers to a modification', () => {
  it('BO-7: 409 order-changed carries the order as it is now', () => {
    expect(modificationProblem(409, { type: '/problems/order-changed', status: 409, order })).toEqual({ kind: 'order-changed', order });
  });

  it('BO-7: 409 order-not-changeable carries the executed or cancelled order', () => {
    expect(modificationProblem(409, { type: '/problems/order-not-changeable', status: 409, order: cancelled })).toEqual({
      kind: 'not-changeable',
      order: cancelled,
    });
  });

  it('BO-8: 422 amendment-rejected gives the reason and the unchanged order', () => {
    expect(modificationProblem(422, { type: '/problems/amendment-rejected', reason: 'market-closed', order })).toEqual({
      kind: 'rejected',
      reason: 'market-closed',
      order,
    });
    expect(modificationProblem(422, { reason: 'insufficient-funds' })).toEqual({ kind: 'rejected', reason: 'insufficient-funds' });
  });

  it('BO-5: a 400 (invalid amendment or malformed request) reads as "invalid"', () => {
    expect(modificationProblem(400, { type: '/problems/invalid-amendment' })).toEqual({ kind: 'invalid' });
    expect(modificationProblem(400, { type: '/problems/malformed-request' })).toEqual({ kind: 'invalid' });
  });

  it('BO-13: 404 reads as "not found"', () => {
    expect(modificationProblem(404, { type: '/problems/order-not-found' })).toEqual({ kind: 'not-found' });
  });

  it('BO-11: server errors, network failures, timeouts and answers without what they promise read as a failure to retry', () => {
    expect(modificationProblem(500, {})).toEqual({ kind: 'failed' });
    expect(modificationProblem(504, undefined)).toEqual({ kind: 'failed' });
    expect(modificationProblem(0, undefined)).toEqual({ kind: 'failed' });
    expect(modificationProblem(409, { type: '/problems/order-changed' })).toEqual({ kind: 'failed' });
    expect(modificationProblem(409, { type: '/problems/something-else', order })).toEqual({ kind: 'failed' });
    expect(modificationProblem(422, { order })).toEqual({ kind: 'failed' });
  });
});

describe('cancellationProblem — the answers to a cancellation', () => {
  it('BO-7: 409 order-changed and order-not-changeable carry the order as it is now', () => {
    expect(cancellationProblem(409, { type: '/problems/order-changed', order })).toEqual({ kind: 'order-changed', order });
    expect(cancellationProblem(409, { type: '/problems/order-not-changeable', order: cancelled })).toEqual({ kind: 'not-changeable', order: cancelled });
  });

  it('BO-13: 404 reads as "not found"', () => {
    expect(cancellationProblem(404, {})).toEqual({ kind: 'not-found' });
  });

  it('BO-11: anything else is a failure to retry with the same version', () => {
    expect(cancellationProblem(500, {})).toEqual({ kind: 'failed' });
    expect(cancellationProblem(0, undefined)).toEqual({ kind: 'failed' });
    expect(cancellationProblem(400, {})).toEqual({ kind: 'failed' });
    expect(cancellationProblem(409, {})).toEqual({ kind: 'failed' });
  });
});
