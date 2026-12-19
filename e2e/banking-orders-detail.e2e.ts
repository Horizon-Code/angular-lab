/**
 * Order detail: every row, the status notes, the actions only when changeable, not found (unknown,
 * malformed, someone else's), load errors, reload and the back button. specs/banking-orders.md
 * AC-8 – AC-13. Against the real stack; demo stack must be fresh: see playwright.config.ts.
 */
import type { Page } from '@playwright/test';
import { API, csrfHeader, INSTRUMENT_NAME, recordRequests, setScenario, TICKET } from './support/banking';
import {
  cancelThroughApi,
  detailHeading,
  isOrderRead,
  isOrderUrl,
  marketPrice,
  modifyForm,
  modifyHeading,
  NOTE,
  ORDER_TEXT,
  orderButtons,
  orderEntry,
  orderRow,
  ordersUrl,
  orderUrl,
  openOrder,
  placeThroughApi,
  readOrder,
} from './support/orders';
import { DEMO_USERS, signInAtProvider } from './support/sign-in';
import {
  expect,
  moneyText,
  orderDate,
  placeAtMarketLimitBuy,
  placeMarketBuy,
  placeOpenLimitBuy,
  priceText,
  readFullOrder,
  test,
  untilStatus,
  type FullOrder,
} from './support/order-setup';

/** Start of every status note (none is shown for an open order). */
const ANY_NOTE = ['Part of this order has executed.', NOTE.executed, 'This order was cancelled'];

/** The rows of an open below-market VWCE limit buy (AC-8). */
async function expectOpenLimitDetail(page: Page, order: FullOrder): Promise<void> {
  await expect(detailHeading(page, order.orderId)).toBeVisible();
  await expect(orderRow(page, 'Status')).toHaveText('Open');
  await expect(orderRow(page, 'Instrument')).toHaveText(`${INSTRUMENT_NAME.VWCE} (VWCE)`);
  await expect(orderRow(page, 'Side')).toHaveText('Buy');
  await expect(orderRow(page, 'Order type')).toHaveText('Limit');
  await expect(orderRow(page, 'Quantity')).toHaveText(String(order.quantity));
  await expect(orderRow(page, 'Executed')).toHaveText(`0 of ${order.quantity}`);
  await expect(orderRow(page, 'Remaining')).toHaveText(String(order.quantity));
  await expect(orderRow(page, 'Limit price')).toHaveText(priceText(order.price!, 'EUR'));
  await expect(orderRow(page, 'Average executed price')).toHaveCount(0);
  await expect(orderRow(page, 'Estimated total')).toHaveText(moneyText(order.estimatedTotal));
  await expect(orderRow(page, 'Fees charged')).toHaveText(moneyText(order.feesCharged));
  await expect(orderRow(page, 'Placed')).toHaveText(orderDate(order.createdAt));
  await expect(orderRow(page, 'Last updated')).toHaveText(orderDate(order.updatedAt));
  for (const note of ANY_NOTE) await expect(page.getByText(note)).toHaveCount(0);
  await expect(orderButtons(page).modify).toBeVisible();
  await expect(orderButtons(page).cancel).toBeVisible();
}

async function expectNoActions(page: Page): Promise<void> {
  await expect(orderButtons(page).modify).toHaveCount(0);
  await expect(orderButtons(page).cancel).toHaveCount(0);
  await expect(orderRow(page, 'Remaining')).toHaveCount(0);
}

test.describe('Order detail', () => {
  test('AC-8: an open limit buy opened from its list entry shows Loading, then every row, no note, Modify order and Cancel order', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 2);
    const order = await readFullOrder(request, orderId);
    // Nothing executed yet: no fee charged (domain rule 8).
    expect(order.feesCharged.amount).toBe(0);

    await page.goto(ordersUrl('slow'));
    await orderEntry(page, orderId).click();
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.detailLoading })).toHaveText(ORDER_TEXT.detailLoading);
    await expectOpenLimitDetail(page, order);
  });

  test('AC-8: the same order opened by its URL in a new page (deep link) shows Loading, then the same detail', async ({ context, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 2);
    const order = await readFullOrder(request, orderId);

    const fresh = await context.newPage();
    await fresh.goto(orderUrl(orderId, 'slow'));
    await expect(fresh.getByRole('status').filter({ hasText: ORDER_TEXT.detailLoading })).toHaveText(ORDER_TEXT.detailLoading);
    await expectOpenLimitDetail(fresh, order);
    await fresh.close();
  });

  test('AC-9: a partly executed order shows its executed part, remaining, average price in GBp, fees as returned, the note and both actions', async ({ page, request }) => {
    // Timing: half of the at-market limit buy executes 5 s after placement, the rest only at 65 s.
    const { orderId } = await placeAtMarketLimitBuy(request, 10);
    const order = await untilStatus(request, orderId, 'partially-executed');
    expect(order.executedQuantity).toBe(5);
    // Domain rule 8: the fee follows what executed; 5 × 12.45 GBP ≈ 72.83 EUR → the 1.50 minimum, charged now.
    expect(order.feesCharged).toEqual({ amount: 1.5, currency: 'EUR' });

    await openOrder(page, orderId);
    await expect(orderRow(page, 'Status')).toHaveText('Partly executed');
    await expect(orderRow(page, 'Instrument')).toHaveText(`${INSTRUMENT_NAME.BRIT} (BRIT)`);
    await expect(orderRow(page, 'Quantity')).toHaveText('10');
    await expect(orderRow(page, 'Executed')).toHaveText('5 of 10');
    await expect(orderRow(page, 'Remaining')).toHaveText('5');
    await expect(orderRow(page, 'Limit price')).toHaveText(priceText(order.price!, 'GBp'));
    await expect(orderRow(page, 'Average executed price')).toHaveText(priceText(order.averageExecutedPrice!, 'GBp'));
    await expect(orderRow(page, 'Fees charged')).toHaveText(moneyText(order.feesCharged));
    await expect(orderRow(page, 'Fees charged')).toHaveText('1.50 EUR');
    await expect(page.getByText(NOTE.partly(5), { exact: true })).toBeVisible();
    await expect(orderButtons(page).modify).toBeVisible();
    await expect(orderButtons(page).cancel).toBeVisible();
  });

  test('AC-10: an executed order shows Executed, its note and no actions', async ({ page, request }) => {
    const orderId = await placeMarketBuy(request, 1);
    const order = await untilStatus(request, orderId, 'executed');

    await openOrder(page, orderId);
    await expect(orderRow(page, 'Status')).toHaveText('Executed');
    await expect(orderRow(page, 'Executed')).toHaveText('1 of 1');
    await expect(orderRow(page, 'Order type')).toHaveText('Market');
    await expect(orderRow(page, 'Limit price')).toHaveCount(0);
    await expect(orderRow(page, 'Average executed price')).toHaveText(priceText(order.averageExecutedPrice!, 'GBp'));
    await expect(page.getByText(NOTE.executed, { exact: true })).toBeVisible();
    await expectNoActions(page);
  });

  test('AC-10: an order cancelled before anything executed shows its note and no actions', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await cancelThroughApi(request, orderId);

    await openOrder(page, orderId);
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(page.getByText(NOTE.cancelledBefore, { exact: true })).toBeVisible();
    await expectNoActions(page);
  });

  test('AC-10: an order cancelled after a partial execution shows "cancelled after 1 of 2" and no actions', async ({ page, request }) => {
    const { orderId } = await placeAtMarketLimitBuy(request, 2);
    await untilStatus(request, orderId, 'partially-executed');
    await cancelThroughApi(request, orderId);

    await openOrder(page, orderId);
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(orderRow(page, 'Executed')).toHaveText('1 of 2');
    await expect(page.getByText(NOTE.cancelledAfter(1, 2), { exact: true })).toBeVisible();
    await expectNoActions(page);
  });

  test("AC-11: an unknown, a malformed and another client's reference all show the same not-found view, with no order data", async ({ page, browser, baseURL }) => {
    // Ben (another client) places an order in a clean browser; ana (this page) then opens it. Ben never signs out.
    const benContext = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, locale: 'en-US', timezoneId: 'Europe/Madrid' });
    let bensOrder: string | undefined;
    try {
      const ben = await benContext.newPage();
      await ben.goto(TICKET);
      await signInAtProvider(ben, DEMO_USERS.ben);
      await expect(ben.getByText(`Signed in as ${DEMO_USERS.ben.name}`)).toBeVisible();
      const price = Math.floor((await marketPrice(ben.request, 'ACME')) * 0.9); // below market: stays open
      bensOrder = await placeThroughApi(ben.request, { symbol: 'ACME', side: 'buy', type: 'limit', quantity: 1, price });

      const references = ['ORD-999999', 'not%20valid!', bensOrder];
      const shown: string[] = [];
      for (const reference of references) {
        for (const url of [`${TICKET}/orders/${reference}`, `${TICKET}/orders/${reference}/modify`]) {
          await page.goto(url);
          const notFound = page.getByRole('alert').filter({ hasText: ORDER_TEXT.notFound });
          await expect(notFound).toBeVisible();
          await expect(page.getByRole('link', { name: ORDER_TEXT.backToYourOrders })).toBeVisible();
          // No order data at all.
          await expect(page.locator('dl')).toHaveCount(0);
          await expect(page.getByRole('heading', { name: /^(Modify order|Order) / })).toHaveCount(0);
          await expect(page.getByText(INSTRUMENT_NAME.ACME)).toHaveCount(0);
          await expect(modifyForm(page).quantity).toHaveCount(0);
          shown.push(await notFound.innerText());
        }
      }
      // Identical in every case: the view does not tell "someone else's" from "does not exist".
      expect(new Set(shown).size).toBe(1);

      await page.getByRole('link', { name: ORDER_TEXT.backToYourOrders }).click();
      await expect(page.getByRole('heading', { name: ORDER_TEXT.listHeading, exact: true })).toBeVisible();
    } finally {
      if (bensOrder) {
        const { version } = await readOrder(benContext.request, bensOrder);
        await benContext.request.post(`${API}/orders/${bensOrder}/cancellation`, {
          data: { expectedVersion: version },
          headers: await csrfHeader(benContext.request),
        });
      }
      await benContext.close();
    }
  });

  test('AC-12: loading the order fails with a server error — error with Try again (focused); Try again shows the detail', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);

    await page.goto(orderUrl(orderId, 'server-error'));
    const error = page.getByText(ORDER_TEXT.detailError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(page.locator('dl')).toHaveCount(0);

    await setScenario(page, null);
    const reads = recordRequests(page, isOrderRead(orderId));
    await orderButtons(page).tryAgain.click();
    await expect(detailHeading(page, orderId)).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Open');
    expect(reads).toHaveLength(1);
  });

  test('AC-12: loading the order fails on the network — error with Try again; Try again shows the detail', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await page.route(isOrderUrl(orderId), (route) => route.abort('failed'), { times: 1 });

    await page.goto(orderUrl(orderId));
    await expect(page.getByText(ORDER_TEXT.detailError, { exact: true })).toBeVisible();
    await orderButtons(page).tryAgain.click();
    await expect(detailHeading(page, orderId)).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Open');
  });

  test('AC-13: reloading the modify form reads the order again and drops the edits', async ({ page, request }) => {
    const { orderId, price } = await placeOpenLimitBuy(request, 1);
    await openOrder(page, orderId);
    await orderButtons(page).modify.click();
    const form = modifyForm(page);
    await expect(modifyHeading(page, orderId)).toBeVisible();
    await form.quantity.fill('2');
    await form.limitPrice.fill(String(price + 1));

    const read = page.waitForRequest(isOrderRead(orderId));
    await page.reload();
    await read;
    await expect(modifyHeading(page, orderId)).toBeVisible();
    await expect(form.quantity).toHaveValue('1');
    await expect(form.limitPrice).toHaveValue(String(price));
  });

  test('AC-13: reloading the detail with the cancel confirmation open reads the order again and closes the confirmation', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openOrder(page, orderId);
    await orderButtons(page).cancel.click();
    await expect(page.getByRole('heading', { name: ORDER_TEXT.cancelHeading })).toBeVisible();

    const read = page.waitForRequest(isOrderRead(orderId));
    await page.reload();
    await read;
    await expect(detailHeading(page, orderId)).toBeVisible();
    await expect(page.getByRole('heading', { name: ORDER_TEXT.cancelHeading })).toHaveCount(0);
    await expect(orderButtons(page).yesCancel).toHaveCount(0);
    await expect(orderButtons(page).cancel).toBeVisible();
    expect((await readOrder(request, orderId)).status).toBe('open');
  });

  test("AC-13: after cancelling, the browser's back button to the detail reads it again: Cancelled, no actions", async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await page.goto(ordersUrl());
    await orderEntry(page, orderId).click();
    await expect(detailHeading(page, orderId)).toBeVisible();
    await orderButtons(page).cancel.click();
    await orderButtons(page).yesCancel.click();
    await expect(page.getByText(ORDER_TEXT.cancelled, { exact: true })).toBeVisible();

    await page.getByRole('link', { name: ORDER_TEXT.backToYourOrders }).click();
    await expect(orderEntry(page, orderId)).toBeVisible();
    const read = page.waitForRequest(isOrderRead(orderId));
    await page.goBack();
    await read;
    await expect(detailHeading(page, orderId)).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(page.getByText(NOTE.cancelledBefore, { exact: true })).toBeVisible();
    await expectNoActions(page);
  });
});
