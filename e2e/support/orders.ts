import { expect, type APIRequestContext, type Locator, type Page, type Request } from '@playwright/test';
import { API, csrfHeader, TICKET } from './banking';

/**
 * Support for the order list, detail, modify and cancel E2E tests (spec
 * banking-orders). Every text here is copied EXACTLY from the spec ("States",
 * "Status notes on the detail", client checks, entry points): a change of
 * wording must break a test. Reason texts for a 422 are the review flow's
 * (`REASON_TEXT` in ./banking).
 *
 * Server behaviour the tests rely on (no scenario): market orders execute
 * after 5 s; limit/stop orders, while the price allows, half at 5 s and the
 * rest at 65 s. `place-held` keeps an order open for good.
 */

export const ORDER_TEXT = {
  // Entry points
  yourOrders: 'Your orders',
  viewYourOrders: 'View your orders',
  buyOrSell: 'Buy or sell',
  backToYourOrders: 'Back to your orders',
  // Order list
  listHeading: 'Your orders',
  listLoading: 'Loading your orders…',
  listError: "We couldn't load your orders.",
  listEmpty: 'You have no orders yet.',
  // Order detail
  detailLoading: 'Loading this order…',
  detailError: "We couldn't load this order.",
  notFound: "We couldn't find this order.",
  // Modify form
  partlyPriceHint: "The price of a partly executed order can't be changed.",
  saving: 'Saving your change…',
  saveError: "We couldn't confirm whether your change was saved.",
  rejectedHeading: 'The bank did not accept this change',
  unchanged: 'Your order is unchanged.',
  invalid: "The bank couldn't process this change. Check the quantity and price.",
  // Cancel
  cancelHeading: 'Cancel this order?',
  cancelling: 'Cancelling your order…',
  cancelError: "We couldn't confirm whether your order was cancelled.",
  // Messages after a change
  modified: 'Your order has been modified.',
  cancelled: 'Your order has been cancelled.',
  changedElsewhere: 'This order changed since you last saw it. Check it and try again if you still want to.',
  notChangeable: "We couldn't make this change because the order is no longer open.",
} as const;

/** Client checks on the modify form (shown next to the field; nothing is sent). */
export const CHECK_TEXT = {
  quantityNotPositive: 'Enter a quantity greater than zero.',
  quantityNotWhole: 'Quantity must be a whole number of shares.',
  priceRequired: 'Enter a price for this order type.',
  priceNotPositive: 'The price must be greater than zero.',
  nothingChanged: "You haven't changed anything yet.",
} as const;

export type OrderStatus = 'open' | 'partially-executed' | 'executed' | 'cancelled';
export const STATUS_TEXT: Readonly<Record<OrderStatus, string>> = {
  open: 'Open',
  'partially-executed': 'Partly executed',
  executed: 'Executed',
  cancelled: 'Cancelled',
};

/** Status notes on the detail (none for an open order). */
export const NOTE = {
  partly: (remaining: number) => `Part of this order has executed. You can change or cancel only the remaining ${remaining}.`,
  executed: 'This order has been fully executed. It can no longer be modified or cancelled.',
  cancelledAfter: (executed: number, quantity: number) =>
    `This order was cancelled after ${executed} of ${quantity} had executed. What executed stays executed.`,
  cancelledBefore: 'This order was cancelled before anything executed.',
} as const;

/** The cancel confirmation's text. */
export const CANCEL_TEXT = {
  open: (side: 'Buy' | 'Sell', quantity: number, instrumentName: string) =>
    `${side} ${quantity} ${instrumentName}. Nothing has executed yet, so the whole order will be cancelled.`,
  partly: (side: 'Buy' | 'Sell', instrumentName: string, executed: number, quantity: number, remaining: number) =>
    `${side} ${instrumentName}. ${executed} of ${quantity} have already executed and stay executed. The remaining ${remaining} will be cancelled.`,
} as const;

// ── URLs ───────────────────────────────────────────────────────────────────

const withScenario = (path: string, scenario?: string) => (scenario ? `${path}?scenario=${encodeURIComponent(scenario)}` : path);
export const ordersUrl = (scenario?: string) => withScenario(`${TICKET}/orders`, scenario);
export const orderUrl = (orderId: string, scenario?: string) => withScenario(`${TICKET}/orders/${orderId}`, scenario);
export const modifyUrl = (orderId: string, scenario?: string) => withScenario(`${TICKET}/orders/${orderId}/modify`, scenario);

// ── The order as the server returns it (observation and setup, never to fake answers) ──

export interface ApiOrder {
  readonly orderId: string;
  readonly symbol: string;
  readonly instrumentName: string;
  readonly side: 'buy' | 'sell';
  readonly type: 'market' | 'limit' | 'stop';
  readonly quantity: number;
  readonly executedQuantity: number;
  readonly remainingQuantity: number;
  readonly price?: number;
  readonly averageExecutedPrice?: number;
  readonly tradingCurrency: string;
  readonly status: OrderStatus;
  readonly changeable: boolean;
  readonly version: number;
}

export async function readOrder(request: APIRequestContext, orderId: string): Promise<ApiOrder> {
  const response = await request.get(`${API}/orders/${orderId}`);
  expect(response.status(), `GET order ${orderId}`).toBe(200);
  return (await response.json()) as ApiOrder;
}

export async function listOrders(request: APIRequestContext): Promise<ApiOrder[]> {
  const response = await request.get(`${API}/orders`);
  expect(response.status(), 'GET orders').toBe(200);
  return (await response.json()) as ApiOrder[];
}

/** A change made from "the other tab" (the API, with CSRF), at the order's current version. */
export async function modifyThroughApi(request: APIRequestContext, orderId: string, change: { quantity: number; price?: number }): Promise<ApiOrder> {
  const { version } = await readOrder(request, orderId);
  const response = await request.patch(`${API}/orders/${orderId}`, { data: { ...change, expectedVersion: version }, headers: await csrfHeader(request) });
  expect(response.status(), 'modification from the other tab').toBe(200);
  return (await response.json()) as ApiOrder;
}

export async function cancelThroughApi(request: APIRequestContext, orderId: string): Promise<ApiOrder> {
  const { version } = await readOrder(request, orderId);
  const response = await request.post(`${API}/orders/${orderId}/cancellation`, { data: { expectedVersion: version }, headers: await csrfHeader(request) });
  expect(response.status(), 'cancellation from the other tab').toBe(200);
  return (await response.json()) as ApiOrder;
}

/**
 * Places an order through the API (preview, then confirmation, with CSRF).
 * `scenario` goes on the confirmation (e.g. `place-held`). Returns the reference.
 */
export async function placeThroughApi(
  request: APIRequestContext,
  draft: { symbol: string; side: 'buy' | 'sell'; type: 'market' | 'limit' | 'stop'; quantity: number; price?: number },
  scenario?: string,
): Promise<string> {
  const headers = await csrfHeader(request);
  const cash = (await (await request.get(`${API}/cash-account`)).json()) as { id: string };
  const created = await request.post(`${API}/orders/previews`, { data: { ...draft, cashAccountId: cash.id }, headers });
  expect(created.status(), 'preview creation').toBe(200);
  const previewBody = (await created.json()) as { outcome: string; previewId: string; consentRequired: boolean };
  expect(previewBody.outcome).toBe('ok');
  const placed = await request.post(`${API}/orders`, {
    data: { previewId: previewBody.previewId, consentAccepted: previewBody.consentRequired },
    headers: scenario ? { ...headers, 'X-Lab-Scenario': scenario } : headers,
  });
  expect(placed.status(), 'confirmation').toBe(200);
  const body = (await placed.json()) as { outcome: string; orderId: string };
  expect(body.outcome).toBe('accepted');
  return body.orderId;
}

/** The instrument's current price (to place below-market or at-market limit orders). */
export async function marketPrice(request: APIRequestContext, symbol: string): Promise<number> {
  const instruments = (await (await request.get(`${API}/instruments`)).json()) as { symbol: string; price: number }[];
  const found = instruments.find((i) => i.symbol === symbol);
  if (!found) throw new Error(`No instrument ${symbol}`);
  return found.price;
}

// ── Observing requests ─────────────────────────────────────────────────────

const path = (request: Request) => new URL(request.url()).pathname;
export const isOrdersList = (r: Request) => r.method() === 'GET' && path(r) === `${API}/orders`;
export const isOrderRead = (orderId: string) => (r: Request) => r.method() === 'GET' && path(r) === `${API}/orders/${orderId}`;
export const isModification = (orderId: string) => (r: Request) => r.method() === 'PATCH' && path(r) === `${API}/orders/${orderId}`;
export const isCancellation = (orderId: string) => (r: Request) => r.method() === 'POST' && path(r) === `${API}/orders/${orderId}/cancellation`;
export const modificationBody = (r: Request) => r.postDataJSON() as { quantity: number; price?: number; expectedVersion: number };
export const cancellationBody = (r: Request) => r.postDataJSON() as { expectedVersion: number };

/** URL predicates for `page.route` (network failures only, AGENTS.md). */
export const isOrdersListUrl = (url: URL) => url.pathname === `${API}/orders`;
export const isOrderUrl = (orderId: string) => (url: URL) => url.pathname === `${API}/orders/${orderId}`;
export const isCancellationUrl = (orderId: string) => (url: URL) => url.pathname === `${API}/orders/${orderId}/cancellation`;

// ── Screens ──────────────────────────────────────────────────────────────────

/** One entry of the list, found by its reference (each entry is one link). */
export function orderEntry(page: Page, orderId: string): Locator {
  return page.getByRole('link', { name: new RegExp(`Reference: ${orderId}\\b`) });
}

/** Every entry of the list, in the order shown. */
export function orderEntries(page: Page): Locator {
  return page.getByRole('link', { name: /Reference: ORD-/ });
}

/** The value of one row of the detail or the form ("Status", "Executed"…). */
export function orderRow(page: Page, label: string): Locator {
  return page.locator('dl div').filter({ has: page.locator('dt').getByText(label, { exact: true }) }).locator('dd');
}

export function orderButtons(page: Page) {
  return {
    refresh: page.getByRole('button', { name: 'Refresh' }),
    tryAgain: page.getByRole('button', { name: 'Try again' }),
    modify: page.getByRole('button', { name: 'Modify order' }),
    cancel: page.getByRole('button', { name: 'Cancel order', exact: true }),
    save: page.getByRole('button', { name: 'Save change' }),
    backToOrder: page.getByRole('button', { name: 'Back to order' }),
    yesCancel: page.getByRole('button', { name: 'Yes, cancel order' }),
    keep: page.getByRole('button', { name: 'Keep order' }),
  };
}

export function modifyForm(page: Page) {
  return {
    quantity: page.getByRole('spinbutton', { name: 'Quantity', exact: true }),
    remaining: page.getByRole('spinbutton', { name: 'Remaining quantity', exact: true }),
    limitPrice: page.getByRole('spinbutton', { name: 'Limit price', exact: true }),
    stopPrice: page.getByRole('spinbutton', { name: 'Stop price', exact: true }),
  };
}

export const detailHeading = (page: Page, orderId: string) => page.getByRole('heading', { name: `Order ${orderId}`, exact: true });
export const modifyHeading = (page: Page, orderId: string) => page.getByRole('heading', { name: `Modify order ${orderId}`, exact: true });

/** Opens the detail and waits for it. */
export async function openOrder(page: Page, orderId: string, scenario?: string): Promise<void> {
  await page.goto(orderUrl(orderId, scenario));
  await expect(detailHeading(page, orderId)).toBeVisible();
}
