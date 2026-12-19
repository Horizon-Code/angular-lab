import type {
  CashAccount,
  Instrument,
  Order,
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

// ── Placed orders (spec banking-orders, API contract) ──

/** References as the server makes them. */
export const OPEN_ORDER_ID = 'ORD-000042';
export const PARTLY_ORDER_ID = 'ORD-000041';
export const EXECUTED_ORDER_ID = 'ORD-000040';
export const CANCELLED_ORDER_ID = 'ORD-000039';

/** An open below-market limit buy of 10 VWCE at 120.50 EUR, nothing executed. Pass overrides for other cases. */
export function order(overrides: Partial<Order> = {}): Order {
  return {
    orderId: OPEN_ORDER_ID,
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
    version: 0,
    createdAt: '2026-12-19T21:18:00Z',
    updatedAt: '2026-12-19T21:18:00Z',
    ...overrides,
  };
}

export const OPEN_LIMIT_ORDER: Order = order();

/** An at-market limit buy of 10 ACME (USD) with 5 executed: price fixed, remaining 5. */
export const PARTLY_EXECUTED_ORDER: Order = order({
  orderId: PARTLY_ORDER_ID,
  symbol: 'ACME',
  instrumentName: 'Acme Corp (USD)',
  price: 215,
  tradingCurrency: 'USD',
  executedQuantity: 5,
  remainingQuantity: 5,
  averageExecutedPrice: 212.35,
  status: 'partially-executed',
  estimatedTotal: { amount: 1983.65, currency: 'EUR' },
  feesCharged: { amount: 4.95, currency: 'EUR' },
  version: 1,
  createdAt: '2026-12-19T21:10:00Z',
  updatedAt: '2026-12-19T21:10:05Z',
});

/** A market sell of 4 BRIT (quoted in pence), fully executed. */
export const EXECUTED_ORDER: Order = order({
  orderId: EXECUTED_ORDER_ID,
  symbol: 'BRIT',
  instrumentName: 'British Utilities (London, quoted in pence)',
  side: 'sell',
  type: 'market',
  quantity: 4,
  executedQuantity: 4,
  remainingQuantity: 0,
  price: undefined,
  averageExecutedPrice: 1250.5,
  tradingCurrency: 'GBp',
  status: 'executed',
  changeable: false,
  estimatedTotal: { amount: 56.07, currency: 'EUR' },
  feesCharged: { amount: 2.5, currency: 'EUR' },
  version: 1,
  createdAt: '2026-12-19T21:00:00Z',
  updatedAt: '2026-12-19T21:00:05Z',
});

/** A stop buy of 3 VWCE cancelled before anything executed. */
export const CANCELLED_ORDER: Order = order({
  orderId: CANCELLED_ORDER_ID,
  type: 'stop',
  quantity: 3,
  remainingQuantity: 0,
  price: 140,
  status: 'cancelled',
  changeable: false,
  estimatedTotal: { amount: 422.5, currency: 'EUR' },
  version: 1,
  createdAt: '2026-12-19T20:50:00Z',
  updatedAt: '2026-12-19T20:55:00Z',
});

/** The list as the server returns it: newest first. */
export const ORDERS: Order[] = [OPEN_LIMIT_ORDER, PARTLY_EXECUTED_ORDER, EXECUTED_ORDER, CANCELLED_ORDER];

/** Problem Details bodies the server answers about a placed order. */
export const PROBLEM_ORDER_NOT_FOUND: Problem = { type: '/problems/order-not-found', title: 'Not Found', status: 404, detail: "This order doesn't exist." };
export const PROBLEM_INVALID_AMENDMENT: Problem = {
  type: '/problems/invalid-amendment',
  title: 'Bad Request',
  status: 400,
  detail: 'This change leaves the order as it is.',
};
export function problemOrderChanged(current: Order): Problem {
  return { type: '/problems/order-changed', title: 'Conflict', status: 409, detail: 'This order changed since you last saw it.', order: current };
}
export function problemOrderNotChangeable(current: Order): Problem {
  return { type: '/problems/order-not-changeable', title: 'Conflict', status: 409, detail: 'This order is executed or cancelled: it can no longer change.', order: current };
}
export function problemAmendmentRejected(reason: RejectionReason, current: Order = OPEN_LIMIT_ORDER): Problem {
  return {
    type: '/problems/amendment-rejected',
    title: 'Unprocessable Content',
    status: 422,
    detail: 'The bank did not accept this change. The order is unchanged.',
    reason,
    order: current,
  };
}
