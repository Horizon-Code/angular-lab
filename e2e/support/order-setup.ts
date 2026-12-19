import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { API, csrfHeader, expect, formatMoney, test as bankingTest } from './banking';
import { listOrders, marketPrice, placeThroughApi, readOrder, type ApiOrder, type OrderStatus } from './orders';

/**
 * Setup for the order list, detail, modify and cancel E2E tests (spec banking-orders).
 *
 * Cash (shared demo client ana, 5,000 EUR on a fresh stack): orders that must stay open are
 * below-market VWCE limit buys of 1–2 shares, which only reserve cash and are cancelled after
 * each test; orders that must execute (partly executed, executed) are BRIT orders
 * (12.45 GBP ≈ 14.57 EUR a share), so the whole file spends a few hundred euros at most.
 *
 * Timing (server ExecutionSchedule, no scenario): market orders execute whole 5 s after
 * placement; at-market limit buys execute half at 5 s and the rest at 65 s. Tests wait for
 * those states with `expect.poll` on the server (bounded), never with sleeps, and finish
 * well before 65 s.
 */

export interface Money {
  readonly amount: number;
  readonly currency: string;
}

/** The order as the server returns it, with the fields the detail shows. */
export interface FullOrder extends ApiOrder {
  readonly estimatedTotal: Money;
  readonly feesCharged: Money;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export async function readFullOrder(request: APIRequestContext, orderId: string): Promise<FullOrder> {
  return (await readOrder(request, orderId)) as FullOrder;
}

// ── Placing orders through the API (setup only; the server's real behaviour does the rest) ──

/** A price under the market that is on every demo instrument's tick (0.02, 0.01, 0.5): stays open. */
export async function belowMarketPrice(request: APIRequestContext, symbol: 'VWCE' | 'BRIT' | 'ACME'): Promise<number> {
  return Math.floor((await marketPrice(request, symbol)) * 0.9);
}

/** Open for good: a VWCE limit buy under the market (spec: "below-market limit buy"). */
export async function placeOpenLimitBuy(request: APIRequestContext, quantity = 1): Promise<{ orderId: string; price: number }> {
  const price = await belowMarketPrice(request, 'VWCE');
  const orderId = await placeThroughApi(request, { symbol: 'VWCE', side: 'buy', type: 'limit', quantity, price });
  return { orderId, price };
}

/**
 * An at-market BRIT limit buy (priced at the current price, which is on its 0.5 tick): half executes
 * 5 s after placement, the rest at 65 s (spec: "at-market limit buy").
 */
export async function placeAtMarketLimitBuy(request: APIRequestContext, quantity: number): Promise<{ orderId: string; price: number }> {
  const price = await marketPrice(request, 'BRIT');
  const orderId = await placeThroughApi(request, { symbol: 'BRIT', side: 'buy', type: 'limit', quantity, price });
  return { orderId, price };
}

/** A BRIT market buy: executes whole 5 s after placement. */
export async function placeMarketBuy(request: APIRequestContext, quantity = 1): Promise<string> {
  return placeThroughApi(request, { symbol: 'BRIT', side: 'buy', type: 'market', quantity });
}

/** Waits (bounded) until the server reports the order in `status`; reading also brings executions up to date. */
export async function untilStatus(request: APIRequestContext, orderId: string, status: OrderStatus): Promise<FullOrder> {
  await expect
    .poll(async () => (await readOrder(request, orderId)).status, {
      message: `order ${orderId} to become ${status} (server ExecutionSchedule: 5 s after placement)`,
      timeout: 20_000,
    })
    .toBe(status);
  return readFullOrder(request, orderId);
}

/**
 * Frees the demo client's cash after each test: cancels every order still changeable (open or
 * partly executed), whatever test left it. A 409 means it changed meanwhile: read it and try once more.
 */
export async function cancelChangeableOrders(request: APIRequestContext): Promise<void> {
  const headers = await csrfHeader(request);
  for (const order of await listOrders(request)) {
    if (!order.changeable) continue;
    let version = order.version;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await request.post(`${API}/orders/${order.orderId}/cancellation`, { data: { expectedVersion: version }, headers });
      if (response.status() !== 409) break;
      const now = await readOrder(request, order.orderId);
      if (!now.changeable) break;
      version = now.version;
    }
  }
}

/**
 * The suite's `test` (no pending preview before each test, from ./banking) plus: after each test,
 * the orders it left open are cancelled, so open buys never pile up reservations on the demo cash.
 */
export const test = bankingTest.extend<{ cancelLeftoverOrders: void }>({
  cancelLeftoverOrders: [
    async ({ request }, use) => {
      await use();
      await cancelChangeableOrders(request);
    },
    { auto: true },
  ],
});

export { expect };

// ── How the app shows values (spec "States") ───────────────────────────────

/** `1,650.20 EUR`, as the server returned it. */
export const moneyText = (money: Money) => formatMoney(Math.round(money.amount * 100), money.currency);

/** `128.40 EUR`, `1,245.00 GBp`: 2 to 6 decimals and the trading currency. */
export const priceText = (price: number, currency: string) =>
  `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(price)} ${currency}`;

const DATE = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Madrid', // playwright.config.ts timezoneId
});

/** `d MMM y, HH:mm` in the browser's time zone, e.g. `19 Dec 2026, 22:18`. */
export function orderDate(isoInstant: string): string {
  const part = Object.fromEntries(DATE.formatToParts(new Date(isoInstant)).map((p) => [p.type, p.value]));
  return `${part['day']} ${part['month']} ${part['year']}, ${part['hour']}:${part['minute']}`;
}

export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── Keyboard ─────────────────────────────────────────────────────────────────

/** Presses Tab (only the keyboard) until `target` has focus; fails if it is not reachable. */
export async function tabTo(page: Page, target: Locator, maxPresses = 80): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < maxPresses; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`Not reachable with Tab in ${maxPresses} presses: ${target.toString()}`);
}
