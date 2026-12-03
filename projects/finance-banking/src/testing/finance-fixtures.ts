import type {
  CashAccount,
  Instrument,
  OrderDraftRequest,
  PlaceOrderResponse,
  Preview,
  PreviewOk,
  Problem,
  RateTable,
  RejectionReason,
} from '@lab/finance-data-access';

/**
 * Test data in the shape of the real API (same values as the server's demo data).
 * Tests answer HTTP calls with these through Angular's HttpTestingController.
 */
export const INSTRUMENTS: Instrument[] = [
  { symbol: 'VWCE', name: 'Global equity ETF (EUR)', price: 128.4, currency: 'EUR', tickSize: 0.02, held: 12 },
  { symbol: 'ACME', name: 'Acme Corp (USD)', price: 212.35, currency: 'USD', tickSize: 0.01, held: 0 },
  { symbol: 'BRIT', name: 'British Utilities (London, quoted in pence)', price: 1245, currency: 'GBp', tickSize: 0.5, held: 40 },
];
export const RATES: RateTable = { 'USD->EUR': 0.92, 'GBP->EUR': 1.17 };
/** `available` is the buying power: cash minus what open buy orders reserve (BR-9). */
export const CASH_ACCOUNT: CashAccount = { id: 'cash-eur-1', name: 'Everyday account (EUR)', available: { amount: 5000, currency: 'EUR' } };

// ── Slice 2: stored previews (spec banking-review-server-preview, API contract) ──

/** Opaque ids, as the server makes them (random, URL-safe). */
export const PREVIEW_ID = 'pv_7Qm2xK9rTnB4vW1sLc8dYe';
export const OTHER_PREVIEW_ID = 'pv_Hk3nR8sVb2Lq6Zt0Wx5Ja';

/** What the default ticket sends: 1 VWCE at market from the EUR cash account. */
export const MARKET_DRAFT: OrderDraftRequest = { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 1, cashAccountId: 'cash-eur-1' };
/** A limit buy of a USD instrument: the review shows the limit price and the exchange rate. */
export const LIMIT_USD_DRAFT: OrderDraftRequest = { symbol: 'ACME', side: 'buy', type: 'limit', quantity: 3, price: 210.5, cashAccountId: 'cash-eur-1' };

/** A fresh market preview in EUR, no consent. Pass overrides for other cases. */
export function preview(overrides: Partial<Preview> = {}): Preview {
  return {
    previewId: PREVIEW_ID,
    draft: MARKET_DRAFT,
    instrumentName: 'Global equity ETF (EUR)',
    estimatedValue: { amount: 128.4, currency: 'EUR' },
    fees: { amount: 2.5, currency: 'EUR' },
    estimatedTotal: { amount: 130.9, currency: 'EUR' },
    consentRequired: false,
    createdAt: '2026-12-03T10:00:00Z',
    expiresAt: '2026-12-03T10:03:00Z',
    ...overrides,
  };
}

/** The ACME limit buy priced in EUR with the USD→EUR rate. */
export const USD_LIMIT_PREVIEW: Preview = preview({
  draft: LIMIT_USD_DRAFT,
  instrumentName: 'Acme Corp (USD)',
  estimatedValue: { amount: 580.98, currency: 'EUR' },
  fees: { amount: 4.95, currency: 'EUR' },
  estimatedTotal: { amount: 585.93, currency: 'EUR' },
  fxRate: 0.92,
  expiresAt: '2026-12-03T16:30:00Z',
});

/** A preview whose product needs the KID accepted. */
export const CONSENT_PREVIEW: Preview = preview({ consentRequired: true });

/** `POST /orders/previews` answer: the stored preview plus `outcome: 'ok'`. */
export function previewOk(p: Preview = preview()): PreviewOk {
  return { ...p, outcome: 'ok' };
}

export function rejection(reason: RejectionReason): PlaceOrderResponse {
  return { outcome: 'rejected', reason };
}

export const ORDER_ID = 'ORD-20261203-0042';
export const ORDER_ACCEPTED: PlaceOrderResponse = { outcome: 'accepted', orderId: ORDER_ID, status: 'open' };

/** Problem Details bodies (RFC 9457) the server answers about a preview id. */
export const PROBLEM_NOT_FOUND: Problem = { type: '/problems/preview-not-found', title: 'Preview not found', status: 404 };
export const PROBLEM_MALFORMED: Problem = { type: '/problems/malformed-request', title: 'Malformed request', status: 400 };
export const PROBLEM_SERVER_ERROR: Problem = { type: '/problems/server-error', title: 'Server error', status: 500 };
export function problemExpired(draft: OrderDraftRequest = MARKET_DRAFT): Problem {
  return { type: '/problems/preview-expired', title: 'Preview expired', status: 410, draft };
}
export function problemAlreadyPlaced(orderId = ORDER_ID, orderStatus: 'open' | 'executed' = 'open'): Problem {
  return { type: '/problems/preview-already-used', title: 'Preview already used', status: 409, draft: MARKET_DRAFT, orderId, orderStatus };
}
export function problemAlreadyRejected(reason: RejectionReason, draft: OrderDraftRequest = MARKET_DRAFT): Problem {
  return { type: '/problems/preview-already-used', title: 'Preview already used', status: 409, draft, reason };
}
