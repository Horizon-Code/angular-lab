/**
 * Cancel: the in-page confirmation, Keep order, one request with the version on screen, partial
 * executions kept (and their fee: domain rule 8), stale tabs, failures with Try again, a lost
 * answer, no answer, double submit. specs/banking-orders.md AC-26 – AC-31.
 * Against the real stack; demo stack must be fresh: see playwright.config.ts.
 */
import type { Page } from '@playwright/test';
import { INSTRUMENT_NAME, recordRequests, setScenario } from './support/banking';
import {
  CANCEL_TEXT,
  cancellationBody,
  isCancellation,
  isCancellationUrl,
  modifyThroughApi,
  NOTE,
  ORDER_TEXT,
  orderButtons,
  orderEntry,
  orderRow,
  openOrder,
  readOrder,
} from './support/orders';
import { expect, moneyText, placeAtMarketLimitBuy, placeOpenLimitBuy, readFullOrder, test, untilStatus } from './support/order-setup';

const cancelHeading = (page: Page) => page.getByRole('heading', { name: ORDER_TEXT.cancelHeading });

async function expectCancelledBeforeAnything(page: Page): Promise<void> {
  const message = page.getByText(ORDER_TEXT.cancelled, { exact: true });
  await expect(message).toBeVisible();
  await expect(message).toBeFocused();
  await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
  await expect(page.getByText(NOTE.cancelledBefore, { exact: true })).toBeVisible();
  await expect(orderButtons(page).modify).toHaveCount(0);
  await expect(orderButtons(page).cancel).toHaveCount(0);
}

test.describe('Cancel an order', () => {
  test('AC-26: the confirmation says what is cancelled; Keep order sends nothing; Yes, cancel order shows Cancelling, sends one request with the version, then Cancelled; the list agrees', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 2);
    const before = await readOrder(request, orderId);
    await openOrder(page, orderId);
    const sent = recordRequests(page, isCancellation(orderId));
    const { cancel, yesCancel, keep } = orderButtons(page);

    await cancel.click();
    await expect(cancelHeading(page)).toBeVisible();
    await expect(cancelHeading(page)).toBeFocused();
    await expect(page.getByText(CANCEL_TEXT.open('Buy', 2, INSTRUMENT_NAME.VWCE), { exact: true })).toBeVisible();
    await expect(yesCancel).toBeVisible();
    await expect(keep).toBeVisible();

    await keep.click();
    await expect(cancelHeading(page)).toHaveCount(0);
    await expect(cancel).toBeFocused();
    expect(sent).toHaveLength(0);
    expect((await readOrder(request, orderId)).status).toBe('open');

    await cancel.click();
    // `slow` keeps "Cancelling your order…" on screen (~1.5 s).
    await setScenario(page, 'slow');
    await yesCancel.click();
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.cancelling })).toHaveText(ORDER_TEXT.cancelling);
    await expectCancelledBeforeAnything(page);
    expect(sent).toHaveLength(1);
    expect(cancellationBody(sent[0]!)).toEqual({ expectedVersion: before.version });
    await expect(orderRow(page, 'Executed')).toHaveText('0 of 2');

    await setScenario(page, null);
    await page.getByRole('link', { name: ORDER_TEXT.backToYourOrders }).click();
    await expect(orderEntry(page, orderId).getByText('Cancelled', { exact: true })).toBeVisible();
  });

  test('AC-27: a partly executed order of 10 with 5 executed — the confirmation keeps the 5; after it, Cancelled, 5 of 10, its note, and no more fee', async ({ page, request }) => {
    // Timing: half executes 5 s after placement; the test cancels before the rest executes at 65 s.
    const { orderId } = await placeAtMarketLimitBuy(request, 10);
    const partly = await untilStatus(request, orderId, 'partially-executed');
    expect(partly.executedQuantity).toBe(5);
    await openOrder(page, orderId);

    await orderButtons(page).cancel.click();
    await expect(page.getByText(CANCEL_TEXT.partly('Buy', INSTRUMENT_NAME.BRIT, 5, 10, 5), { exact: true })).toBeVisible();
    await orderButtons(page).yesCancel.click();

    await expect(page.getByText(ORDER_TEXT.cancelled, { exact: true })).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(orderRow(page, 'Executed')).toHaveText('5 of 10');
    await expect(page.getByText(NOTE.cancelledAfter(5, 10), { exact: true })).toBeVisible();
    await expect(orderButtons(page).modify).toHaveCount(0);
    await expect(orderButtons(page).cancel).toHaveCount(0);

    // BO-10 and domain rule 8: the executed part stays, and the cancelled rest costs no fee.
    const cancelled = await readFullOrder(request, orderId);
    expect(cancelled.executedQuantity).toBe(5);
    expect(cancelled.feesCharged).toEqual(partly.feesCharged);
    await expect(orderRow(page, 'Fees charged')).toHaveText(moneyText(partly.feesCharged));
  });
});

test.describe('Cancel an order that changed', () => {
  test("AC-28: modified in tab B, then cancelled in tab A — changed-elsewhere with B's values; still open with Cancel order", async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    const first = await readOrder(request, orderId);
    await openOrder(page, orderId);
    // Tab B, through the API with CSRF (the helper reads the current version, as an open tab would have it).
    const changedInB = await modifyThroughApi(request, orderId, { quantity: 2 });
    const sent = recordRequests(page, isCancellation(orderId));

    await orderButtons(page).cancel.click();
    await orderButtons(page).yesCancel.click();
    const message = page.getByText(ORDER_TEXT.changedElsewhere, { exact: true });
    await expect(message).toBeVisible();
    await expect(message).toBeFocused();
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
    await expect(orderRow(page, 'Status')).toHaveText('Open');
    await expect(orderButtons(page).cancel).toBeVisible();
    expect(cancellationBody(sent[0]!)).toEqual({ expectedVersion: first.version });
    const server = await readOrder(request, orderId);
    expect([server.status, server.version]).toEqual(['open', changedInB.version]);

    // Deciding again works from the order now on screen.
    await orderButtons(page).cancel.click();
    await orderButtons(page).yesCancel.click();
    await expect(page.getByText(ORDER_TEXT.cancelled, { exact: true })).toBeVisible();
    expect(cancellationBody(sent[1]!)).toEqual({ expectedVersion: changedInB.version });
  });

  test('AC-28: cancelled in tab B, then cancelled in tab A — no longer open, Status Cancelled', async ({ page, context, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    const tabB = await context.newPage();
    await openOrder(page, orderId);
    await openOrder(tabB, orderId);
    await orderButtons(tabB).cancel.click();
    await orderButtons(tabB).yesCancel.click();
    await expect(tabB.getByText(ORDER_TEXT.cancelled, { exact: true })).toBeVisible();
    await tabB.close();

    await orderButtons(page).cancel.click();
    await orderButtons(page).yesCancel.click();
    await expect(page.getByText(ORDER_TEXT.notChangeable, { exact: true })).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(orderButtons(page).cancel).toHaveCount(0);
  });
});

test.describe('Cancelling fails', () => {
  test('AC-29: a server error on cancel — error with Try again, order still open; lifted, Try again sends the same version and cancels', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openOrder(page, orderId);
    const sent = recordRequests(page, isCancellation(orderId));
    await orderButtons(page).cancel.click();

    await setScenario(page, 'server-error');
    await orderButtons(page).yesCancel.click();
    const error = page.getByText(ORDER_TEXT.cancelError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(orderButtons(page).tryAgain).toBeVisible();
    expect((await readOrder(request, orderId)).status).toBe('open');

    await setScenario(page, null);
    await orderButtons(page).tryAgain.click();
    await expectCancelledBeforeAnything(page);
    expect(sent).toHaveLength(2);
    expect(cancellationBody(sent[1]!)).toEqual(cancellationBody(sent[0]!));
  });

  test('AC-29: a network failure on cancel — error with Try again, order still open; Try again sends the same version and cancels', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openOrder(page, orderId);
    const sent = recordRequests(page, isCancellation(orderId));
    await orderButtons(page).cancel.click();

    await page.route(isCancellationUrl(orderId), (route) => route.abort('failed'), { times: 1 });
    await orderButtons(page).yesCancel.click();
    await expect(page.getByText(ORDER_TEXT.cancelError, { exact: true })).toBeVisible();
    expect((await readOrder(request, orderId)).status).toBe('open');

    await orderButtons(page).tryAgain.click();
    await expectCancelledBeforeAnything(page);
    expect(sent).toHaveLength(2);
    expect(cancellationBody(sent[1]!)).toEqual(cancellationBody(sent[0]!));
  });

  test('AC-29: cancelled but the answer was lost — Try again shows no longer open with Cancelled; one cancellation, executed part unchanged', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    const before = await readOrder(request, orderId);
    await openOrder(page, orderId);
    const sent = recordRequests(page, isCancellation(orderId));
    await orderButtons(page).cancel.click();

    // cancel-error-after-cancelling: the first cancellation of this order cancels it, then answers 500.
    await setScenario(page, 'cancel-error-after-cancelling');
    await orderButtons(page).yesCancel.click();
    await expect(page.getByText(ORDER_TEXT.cancelError, { exact: true })).toBeVisible();
    const afterFirst = await readOrder(request, orderId);
    expect(afterFirst.status).toBe('cancelled');

    await orderButtons(page).tryAgain.click();
    await expect(page.getByText(ORDER_TEXT.notChangeable, { exact: true })).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(orderButtons(page).cancel).toHaveCount(0);
    expect(sent.map((r) => cancellationBody(r))).toEqual([{ expectedVersion: before.version }, { expectedVersion: before.version }]);
    // Exactly one cancellation: the retry changed nothing (same version as after the first).
    const now = await readOrder(request, orderId);
    expect([now.status, now.version, now.executedQuantity]).toEqual(['cancelled', afterFirst.version, before.executedQuantity]);
  });

  test('AC-30: no answer within 15 s shows the cancel error; Try again cancels the order', async ({ page, request }) => {
    // Timing: change-no-response holds the first cancellation for 30 s (compose) and changes nothing; the app gives up at 15 s.
    test.setTimeout(90_000);
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openOrder(page, orderId);
    const sent = recordRequests(page, isCancellation(orderId));
    await orderButtons(page).cancel.click();

    await setScenario(page, 'change-no-response');
    const pressedAt = Date.now();
    await orderButtons(page).yesCancel.click();
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.cancelling })).toBeVisible();
    const error = page.getByText(ORDER_TEXT.cancelError, { exact: true });
    await expect(error).toBeVisible({ timeout: 30_000 });
    // The app's 15 s timeout, not an early failure and not the server's 30 s answer.
    expect(Date.now() - pressedAt).toBeGreaterThanOrEqual(14_500);
    expect(Date.now() - pressedAt).toBeLessThan(29_000);
    expect((await readOrder(request, orderId)).status).toBe('open');

    await orderButtons(page).tryAgain.click();
    await expectCancelledBeforeAnything(page);
    expect(sent).toHaveLength(2);
    expect(cancellationBody(sent[1]!)).toEqual(cancellationBody(sent[0]!));
  });

  test('AC-31: a double click on Yes, cancel order disables it and marks it busy, and sends exactly one cancellation', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openOrder(page, orderId);
    const sent = recordRequests(page, isCancellation(orderId));
    await orderButtons(page).cancel.click();
    const { yesCancel } = orderButtons(page);

    await setScenario(page, 'slow');
    await yesCancel.dblclick();
    await expect(yesCancel).toBeDisabled();
    await expect(yesCancel).toHaveAttribute('aria-busy', 'true');

    await expectCancelledBeforeAnything(page);
    expect(sent).toHaveLength(1);
  });
});

