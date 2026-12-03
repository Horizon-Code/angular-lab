import { describe, expect, it } from 'vitest';
import type { OrderDraftRequest } from './contract';
import { confirmationProblem, confirmed, discardProblem, previewCreated, previewProblem } from './preview-outcomes';

const draft: OrderDraftRequest = { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 2, cashAccountId: 'cash-eur-1' };
const other: OrderDraftRequest = { ...draft, quantity: 5 };

describe('previewProblem — reading the server answer about a preview id', () => {
  it('BR-3: 404 and 400 both read as "not found", with nothing else', () => {
    expect(previewProblem(404, { type: '/problems/preview-not-found' })).toEqual({ kind: 'not-found' });
    expect(previewProblem(400, { type: '/problems/malformed-request' })).toEqual({ kind: 'not-found' });
  });

  it('BR-4: 410 reads as expired and keeps the draft the server returned', () => {
    expect(previewProblem(410, { status: 410, draft })).toEqual({ kind: 'expired', draft });
  });

  it('BR-2: 409 replays the first decision: the order placed, or the rejection with its draft', () => {
    expect(previewProblem(409, { orderId: 'ORD-1', orderStatus: 'open', draft })).toEqual({ kind: 'already-placed', orderId: 'ORD-1', orderStatus: 'open' });
    expect(previewProblem(409, { reason: 'price-changed', draft })).toEqual({ kind: 'rejected', reason: 'price-changed', draft });
  });

  it('BR-11: server errors, network failures (status 0) and timeouts read as a failure to retry', () => {
    expect(previewProblem(500, { status: 500 })).toEqual({ kind: 'failed' });
    expect(previewProblem(0, undefined)).toEqual({ kind: 'failed' });
    expect(previewProblem(409, {})).toEqual({ kind: 'failed' });
  });
});

describe('creating, confirming and discarding', () => {
  it('BR-1: a created preview gives only its id; a rejection gives its reason', () => {
    expect(
      previewCreated({
        outcome: 'ok',
        previewId: 'p-1',
        draft,
        instrumentName: 'x',
        estimatedValue: { amount: 1, currency: 'EUR' },
        fees: { amount: 1, currency: 'EUR' },
        estimatedTotal: { amount: 2, currency: 'EUR' },
        consentRequired: false,
        createdAt: '2026-12-03T10:00:00Z',
        expiresAt: '2026-12-03T10:03:00Z',
      }),
    ).toEqual({ kind: 'created', previewId: 'p-1' });
    expect(previewCreated({ outcome: 'rejected', reason: 'market-closed' })).toEqual({ kind: 'rejected', reason: 'market-closed' });
  });

  it('BR-5: a confirm-time rejection keeps the reviewed draft', () => {
    expect(confirmed({ outcome: 'accepted', orderId: 'ORD-7', status: 'executed' }, draft)).toEqual({ kind: 'placed', orderId: 'ORD-7', orderStatus: 'executed' });
    expect(confirmed({ outcome: 'rejected', reason: 'price-changed' }, draft)).toEqual({ kind: 'rejected', reason: 'price-changed', draft });
  });

  it('BR-2/BR-4: 409 and 410 on confirm prefer the server draft and fall back to the reviewed one', () => {
    expect(confirmationProblem(410, { draft: other }, draft)).toEqual({ kind: 'expired', draft: other });
    expect(confirmationProblem(410, {}, draft)).toEqual({ kind: 'expired', draft });
    expect(confirmationProblem(409, { orderId: 'ORD-1', orderStatus: 'open' }, draft)).toEqual({ kind: 'already-placed', orderId: 'ORD-1', orderStatus: 'open' });
    expect(confirmationProblem(400, { issues: ['consent-required'] }, draft)).toEqual({ kind: 'failed' });
    expect(confirmationProblem(0, undefined, draft)).toEqual({ kind: 'failed' });
  });

  it('BR-6: discarding something no longer pending (404, 409) is done; anything else failed', () => {
    expect(discardProblem(404)).toEqual({ kind: 'discarded' });
    expect(discardProblem(409)).toEqual({ kind: 'discarded' });
    expect(discardProblem(500)).toEqual({ kind: 'failed' });
    expect(discardProblem(0)).toEqual({ kind: 'failed' });
  });
});
