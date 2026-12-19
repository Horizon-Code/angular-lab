/**
 * Order list: loading, data in the server's order, empty, errors, every status, a new order
 * seen on entry and on Refresh, entry points. specs/banking-orders.md AC-1 – AC-7.
 * Against the real stack; demo stack must be fresh: see playwright.config.ts and support/order-setup.ts.
 */
import {
  buttons,
  createPreview,
  expectOutcome,
  fillTicket,
  INSTRUMENT_NAME,
  openTicket,
  recordRequests,
  REVIEW_URL,
  setScenario,
  TEXT,
  ticketForm,
} from './support/banking';
import { cancelThroughApi, isOrdersList, isOrdersListUrl, listOrders, ORDER_TEXT, orderButtons, orderEntries, orderEntry, ordersUrl } from './support/orders';
import {
  belowMarketPrice,
  expect,
  moneyText,
  orderDate,
  placeAtMarketLimitBuy,
  placeMarketBuy,
  placeOpenLimitBuy,
  readFullOrder,
  test,
  untilStatus,
  type FullOrder,
} from './support/order-setup';
import type { Page } from '@playwright/test';

const listHeading = (page: Page) => page.getByRole('heading', { name: ORDER_TEXT.listHeading, exact: true });
const referencesShown = async (page: Page) =>
  (await orderEntries(page).allInnerTexts()).map((text) => /Reference: (\S+)/.exec(text)?.[1] ?? `(no reference in "${text}")`);

test.describe('Order list', () => {
  test('AC-1: Loading your orders, then one link per order in the server order with side, instrument, type, executed, status, total, date and reference', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    const order = await readFullOrder(request, orderId);

    // `slow` keeps the list request on screen (~1.5 s).
    await page.goto(ordersUrl('slow'));
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.listLoading })).toHaveText(ORDER_TEXT.listLoading);
    await expect(listHeading(page)).toBeVisible();
    await expect(orderEntry(page, orderId)).toBeVisible();

    // Exactly the server's orders, in the server's order (newest first).
    const fromServer = await listOrders(request);
    expect(await referencesShown(page)).toEqual(fromServer.map((o) => o.orderId));
    expect(fromServer[0]?.orderId).toBe(orderId);

    const entry = orderEntry(page, orderId);
    await expect(entry).toContainText(`Buy ${INSTRUMENT_NAME.VWCE} (VWCE)`);
    await expect(entry).toContainText('Limit · 0 of 1 executed');
    await expect(entry.getByText('Open', { exact: true })).toBeVisible();
    await expect(entry).toContainText(`Estimated total ${moneyText(order.estimatedTotal)}`);
    await expect(entry).toContainText(`Placed ${orderDate(order.createdAt)}`);
    await expect(entry).toContainText(`Reference: ${orderId}`);
  });

  test('AC-2: no orders shows "You have no orders yet." with Buy or sell, never the error', async ({ page }) => {
    await page.goto(ordersUrl('orders-empty'));
    await expect(page.getByText(ORDER_TEXT.listEmpty, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: ORDER_TEXT.buyOrSell })).toBeVisible();
    await expect(page.getByText(ORDER_TEXT.listError)).toHaveCount(0);
    await expect(orderEntries(page)).toHaveCount(0);
  });

  test('AC-3: a server error shows the list error with Try again, never "no orders"; Try again shows the list', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);

    await page.goto(ordersUrl('server-error'));
    const error = page.getByText(ORDER_TEXT.listError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(orderButtons(page).tryAgain).toBeVisible();
    await expect(page.getByText(ORDER_TEXT.listEmpty)).toHaveCount(0);
    await expect(orderEntries(page)).toHaveCount(0);

    await setScenario(page, null);
    await orderButtons(page).tryAgain.click();
    await expect(orderEntry(page, orderId)).toBeVisible();
    await expect(error).toHaveCount(0);
  });

  test('AC-3: a network failure shows the list error with Try again, never "no orders"; Try again shows the list', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await page.route(isOrdersListUrl, (route) => route.abort('failed'), { times: 1 });

    await page.goto(ordersUrl());
    await expect(page.getByText(ORDER_TEXT.listError, { exact: true })).toBeVisible();
    await expect(page.getByText(ORDER_TEXT.listEmpty)).toHaveCount(0);

    await orderButtons(page).tryAgain.click();
    await expect(orderEntry(page, orderId)).toBeVisible();
    await expect(page.getByText(ORDER_TEXT.listError)).toHaveCount(0);
  });

  test('AC-4: open, partly executed, executed and cancelled orders show their status text and the server\'s executed counts', async ({ page, request }) => {
    // Timing: the partly executed and executed orders need 5 s after placement (server ExecutionSchedule).
    const partly = await placeAtMarketLimitBuy(request, 2);
    const executed = await placeMarketBuy(request, 1);
    const open = await placeOpenLimitBuy(request, 1);
    const cancelled = await placeOpenLimitBuy(request, 1);
    await cancelThroughApi(request, cancelled.orderId);
    await untilStatus(request, partly.orderId, 'partially-executed');
    await untilStatus(request, executed, 'executed');

    await page.goto(ordersUrl());
    const expected: [string, string, string][] = [
      [open.orderId, 'Open', 'Limit'],
      [partly.orderId, 'Partly executed', 'Limit'],
      [executed, 'Executed', 'Market'],
      [cancelled.orderId, 'Cancelled', 'Limit'],
    ];
    for (const [orderId, status, type] of expected) {
      const server: FullOrder = await readFullOrder(request, orderId);
      const entry = orderEntry(page, orderId);
      await expect(entry.getByText(status, { exact: true })).toBeVisible();
      await expect(entry).toContainText(`${type} · ${server.executedQuantity} of ${server.quantity} executed`);
    }
    // The examples the spec gives: half of 2 executed; the market order whole; nothing in the others.
    await expect(orderEntry(page, partly.orderId)).toContainText('Limit · 1 of 2 executed');
    await expect(orderEntry(page, executed)).toContainText('Market · 1 of 1 executed');
    await expect(orderEntry(page, cancelled.orderId)).toContainText('Limit · 0 of 1 executed');
  });
});

test.describe('A new order in the list', () => {
  test('AC-5: after Order placed, View your orders reads the list from the server and the new order is first, Open', async ({ page, request }) => {
    await openTicket(page);
    await fillTicket(page, { symbol: 'VWCE', side: 'buy', type: 'limit', quantity: 1, price: String(await belowMarketPrice(request, 'VWCE')) });
    await ticketForm(page).reviewOrder.click();
    await expect(page).toHaveURL(REVIEW_URL);
    await buttons(page).confirm.click();
    const reference = await expectOutcome(page, TEXT.placed, 'Open');

    const reads = recordRequests(page, isOrdersList);
    await page.getByRole('link', { name: ORDER_TEXT.viewYourOrders }).click();
    await expect(listHeading(page)).toBeVisible();
    const first = orderEntries(page).first();
    await expect(first).toContainText(`Reference: ${reference}`);
    await expect(first.getByText('Open', { exact: true })).toBeVisible();
    expect(reads.length).toBeGreaterThanOrEqual(1);
  });

  test('Entry points (spec): "This order has already been placed" links to the list with that order first', async ({ page, request }) => {
    // Suggested criterion: the spec's entry points name this view, no AC covers it.
    await createPreview(page, { symbol: 'VWCE', type: 'limit', quantity: 1, price: String(await belowMarketPrice(request, 'VWCE')) });
    await buttons(page).confirm.click();
    const reference = await expectOutcome(page, TEXT.placed, 'Open');
    await page.reload();
    expect(await expectOutcome(page, TEXT.alreadyPlaced, 'Open')).toBe(reference);

    await page.getByRole('link', { name: ORDER_TEXT.viewYourOrders }).click();
    await expect(listHeading(page)).toBeVisible();
    await expect(orderEntries(page).first()).toContainText(`Reference: ${reference}`);
  });

  test('AC-6: an order placed in tab B does not appear in tab A by itself; Refresh shows Loading and the new order first', async ({ page, context, request }) => {
    await page.goto(ordersUrl());
    await expect(listHeading(page)).toBeVisible();
    const readsInA = recordRequests(page, isOrdersList);

    const tabB = await context.newPage();
    await openTicket(tabB);
    await fillTicket(tabB, { symbol: 'VWCE', side: 'buy', type: 'limit', quantity: 1, price: String(await belowMarketPrice(request, 'VWCE')) });
    await ticketForm(tabB).reviewOrder.click();
    await expect(tabB).toHaveURL(REVIEW_URL);
    await buttons(tabB).confirm.click();
    const reference = await expectOutcome(tabB, TEXT.placed, 'Open');
    await tabB.close();

    // Tab A did not change by itself: no read, no entry (BO-1: never polled).
    await expect(orderEntry(page, reference)).toHaveCount(0);
    expect(readsInA).toHaveLength(0);

    await setScenario(page, 'slow');
    await orderButtons(page).refresh.click();
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.listLoading })).toHaveText(ORDER_TEXT.listLoading);
    await expect(orderEntries(page).first()).toContainText(`Reference: ${reference}`);
    expect(readsInA).toHaveLength(1);
  });

  test('AC-7: the ticket links to Your orders, and the list links back with Buy or sell', async ({ page }) => {
    await openTicket(page);
    await page.getByRole('link', { name: ORDER_TEXT.yourOrders, exact: true }).click();
    await expect(page).toHaveURL(/\/finance\/banking\/orders(\?.*)?$/);
    await expect(listHeading(page)).toBeVisible();

    await page.getByRole('link', { name: ORDER_TEXT.buyOrSell }).click();
    await expect(page).toHaveURL(/\/finance\/banking(\?.*)?$/);
    await expect(ticketForm(page).reviewOrder).toBeVisible();
  });
});
