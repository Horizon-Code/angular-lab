/**
 * Modify: prefill, what each kind of order may change, the request (new total, price only when
 * changed, the version on screen), client checks, 400, 422, stale tabs, the bank executing in
 * between, failures with Try again, timeout and double submit. specs/banking-orders.md AC-14 – AC-25.
 * Against the real stack; demo stack must be fresh: see playwright.config.ts.
 */
import type { Page } from '@playwright/test';
import { INSTRUMENT_NAME, REASON_TEXT, recordRequests, setScenario, type RejectionReason } from './support/banking';
import {
  CHECK_TEXT,
  detailHeading,
  isModification,
  isOrderUrl,
  modificationBody,
  modifyForm,
  modifyHeading,
  NOTE,
  ORDER_TEXT,
  orderButtons,
  orderEntry,
  orderRow,
  ordersUrl,
  openOrder,
  placeThroughApi,
  readOrder,
} from './support/orders';
import {
  escapeRegExp,
  expect,
  moneyText,
  placeAtMarketLimitBuy,
  placeOpenLimitBuy,
  priceText,
  readFullOrder,
  test,
  untilStatus,
} from './support/order-setup';

/** Detail → Modify order → the form of `orderId`. */
async function openModifyForm(page: Page, orderId: string): Promise<void> {
  await openOrder(page, orderId);
  await orderButtons(page).modify.click();
  await expect(modifyHeading(page, orderId)).toBeVisible();
}

const rejectedHeading = (page: Page) => page.getByRole('heading', { name: ORDER_TEXT.rejectedHeading });

test.describe('Modify an open order', () => {
  test('AC-14: quantity and price prefilled; saving shows Saving, sends one PATCH with the new total, the new price and the version, then the modified order', async ({ page, request }) => {
    const { orderId, price } = await placeOpenLimitBuy(request, 2);
    const before = await readOrder(request, orderId);
    await openModifyForm(page, orderId);
    const form = modifyForm(page);
    await expect(form.quantity).toHaveValue('2');
    await expect(form.limitPrice).toHaveValue(String(price));
    await expect(orderRow(page, 'Instrument')).toHaveText(`${INSTRUMENT_NAME.VWCE} (VWCE)`);
    await expect(orderRow(page, 'Side')).toHaveText('Buy');
    await expect(orderRow(page, 'Order type')).toHaveText('Limit');

    const newPrice = price + 1; // still under the market, on the 0.02 tick
    await form.quantity.fill('3');
    await form.limitPrice.fill(String(newPrice));
    const sent = recordRequests(page, isModification(orderId));
    // `slow` keeps "Saving your change…" on screen (~1.5 s).
    await setScenario(page, 'slow');
    await orderButtons(page).save.click();
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.saving })).toHaveText(ORDER_TEXT.saving);

    const message = page.getByText(ORDER_TEXT.modified, { exact: true });
    await expect(message).toBeVisible();
    await expect(message).toBeFocused();
    await expect(detailHeading(page, orderId)).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(modificationBody(sent[0]!)).toEqual({ quantity: 3, price: newPrice, expectedVersion: before.version });

    const after = await readFullOrder(request, orderId);
    expect(after.quantity).toBe(3);
    await expect(orderRow(page, 'Quantity')).toHaveText('3');
    await expect(orderRow(page, 'Limit price')).toHaveText(priceText(newPrice, 'EUR'));
    await expect(orderRow(page, 'Estimated total')).toHaveText(moneyText(after.estimatedTotal));
  });

  test('AC-15: changing only the quantity sends no price and the price stays as it was', async ({ page, request }) => {
    const { orderId, price } = await placeOpenLimitBuy(request, 1);
    const before = await readOrder(request, orderId);
    await openModifyForm(page, orderId);

    const sent = recordRequests(page, isModification(orderId));
    await modifyForm(page).quantity.fill('2');
    await orderButtons(page).save.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();

    expect(sent).toHaveLength(1);
    expect(modificationBody(sent[0]!)).toEqual({ quantity: 2, expectedVersion: before.version });
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
    await expect(orderRow(page, 'Limit price')).toHaveText(priceText(price, 'EUR'));
    expect((await readOrder(request, orderId)).price).toBe(price);
  });

  test('AC-16: a partly executed order of 10 with 5 executed — Remaining quantity 5, price read-only with its hint; 3 more sends quantity 8 and no price', async ({ page, request }) => {
    // Timing: half executes 5 s after placement; the test acts before the rest executes at 65 s.
    const { orderId, price } = await placeAtMarketLimitBuy(request, 10);
    const partly = await untilStatus(request, orderId, 'partially-executed');
    expect(partly.executedQuantity).toBe(5);
    await openModifyForm(page, orderId);

    const form = modifyForm(page);
    await expect(orderRow(page, 'Executed')).toHaveText('5 of 10');
    await expect(form.remaining).toHaveValue('5');
    await expect(form.quantity).toHaveCount(0);
    await expect(orderRow(page, 'Limit price')).toHaveText(priceText(price, 'GBp'));
    await expect(page.getByText(ORDER_TEXT.partlyPriceHint, { exact: true })).toBeVisible();
    await expect(form.limitPrice).toHaveCount(0);
    await expect(form.stopPrice).toHaveCount(0);

    const sent = recordRequests(page, isModification(orderId));
    await form.remaining.fill('3');
    await orderButtons(page).save.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(modificationBody(sent[0]!)).toEqual({ quantity: 8, expectedVersion: partly.version });
    await expect(orderRow(page, 'Quantity')).toHaveText('8');
    await expect(orderRow(page, 'Executed')).toHaveText('5 of 8');
    await expect(orderRow(page, 'Remaining')).toHaveText('3');
  });

  test('AC-17: an open market order (place-held) — only Quantity, no price; saving sends no price and shows the new quantity', async ({ page, request }) => {
    const orderId = await placeThroughApi(request, { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 1 }, 'place-held');
    const before = await readOrder(request, orderId);
    await openModifyForm(page, orderId);

    const form = modifyForm(page);
    await expect(orderRow(page, 'Order type')).toHaveText('Market');
    await expect(form.quantity).toHaveValue('1');
    await expect(form.limitPrice).toHaveCount(0);
    await expect(form.stopPrice).toHaveCount(0);
    await expect(page.getByText(/(Limit|Stop) price/)).toHaveCount(0);

    const sent = recordRequests(page, isModification(orderId));
    await form.quantity.fill('2');
    await orderButtons(page).save.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(modificationBody(sent[0]!)).toEqual({ quantity: 2, expectedVersion: before.version });
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
    await expect(orderRow(page, 'Status')).toHaveText('Open');
  });

  test('AC-18: quantity 0, quantity 2.5, empty price, price 0 and no change are blocked with their message, focus on the field, nothing sent', async ({ page, request }) => {
    const { orderId, price } = await placeOpenLimitBuy(request, 1);
    await openModifyForm(page, orderId);
    const form = modifyForm(page);
    const { save } = orderButtons(page);
    const sent = recordRequests(page, isModification(orderId));

    await form.quantity.fill('0');
    await save.click();
    await expect(page.getByText(CHECK_TEXT.quantityNotPositive, { exact: true })).toBeVisible();
    await expect(form.quantity).toBeFocused();
    await expect(form.quantity).toHaveAccessibleDescription(new RegExp(escapeRegExp(CHECK_TEXT.quantityNotPositive)));

    await form.quantity.fill('2.5');
    await save.click();
    await expect(page.getByText(CHECK_TEXT.quantityNotWhole, { exact: true })).toBeVisible();
    await expect(form.quantity).toBeFocused();

    await form.quantity.fill('1');
    await form.limitPrice.fill('');
    await save.click();
    await expect(page.getByText(CHECK_TEXT.priceRequired, { exact: true })).toBeVisible();
    await expect(form.limitPrice).toBeFocused();
    await expect(form.limitPrice).toHaveAccessibleDescription(new RegExp(escapeRegExp(CHECK_TEXT.priceRequired)));

    await form.limitPrice.fill('0');
    await save.click();
    await expect(page.getByText(CHECK_TEXT.priceNotPositive, { exact: true })).toBeVisible();
    await expect(form.limitPrice).toBeFocused();

    await form.limitPrice.fill(String(price));
    await save.click();
    const nothingChanged = page.getByText(CHECK_TEXT.nothingChanged, { exact: true });
    await expect(nothingChanged).toBeVisible();
    await expect(nothingChanged).toBeFocused();
    for (const text of [CHECK_TEXT.quantityNotPositive, CHECK_TEXT.quantityNotWhole, CHECK_TEXT.priceRequired, CHECK_TEXT.priceNotPositive]) {
      await expect(page.getByText(text)).toHaveCount(0);
    }

    expect(sent).toHaveLength(0);
    await expect(modifyHeading(page, orderId)).toBeVisible();
  });

  test('AC-19: a 400 from the server (amendment-invalid) shows the invalid message on the form with the entries kept', async ({ page, request }) => {
    const { orderId, price } = await placeOpenLimitBuy(request, 1);
    await openModifyForm(page, orderId);
    const form = modifyForm(page);
    await form.quantity.fill('2');
    await form.limitPrice.fill(String(price + 1));

    await setScenario(page, 'amendment-invalid');
    await orderButtons(page).save.click();
    await expect(page.getByText(ORDER_TEXT.invalid, { exact: true })).toBeVisible();
    await expect(modifyHeading(page, orderId)).toBeVisible();
    await expect(form.quantity).toHaveValue('2');
    await expect(form.limitPrice).toHaveValue(String(price + 1));
    const server = await readOrder(request, orderId);
    expect([server.quantity, server.price]).toEqual([1, price]);
  });

  for (const reason of ['insufficient-funds', 'market-closed', 'invalid-price', 'position-exceeded'] as const satisfies readonly RejectionReason[]) {
    test(`AC-20: the bank refuses the change with ${reason} — heading, reason, "unchanged", entries kept; lifted, Save change modifies`, async ({ page, request }) => {
      const { orderId } = await placeOpenLimitBuy(request, 1);
      await openModifyForm(page, orderId);
      const form = modifyForm(page);
      await form.quantity.fill('2');

      await setScenario(page, `rejected:${reason}`);
      await orderButtons(page).save.click();
      await expect(rejectedHeading(page)).toBeVisible();
      await expect(rejectedHeading(page)).toBeFocused();
      await expect(page.getByText(REASON_TEXT[reason], { exact: true })).toBeVisible();
      await expect(page.getByText(ORDER_TEXT.unchanged, { exact: true })).toBeVisible();
      await expect(form.quantity).toHaveValue('2');
      expect((await readOrder(request, orderId)).quantity).toBe(1);

      await setScenario(page, null);
      await orderButtons(page).save.click();
      await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
      await expect(orderRow(page, 'Quantity')).toHaveText('2');
    });
  }
});

test.describe('Modify an order that changed', () => {
  test('AC-21: modified in tab B, then saved in tab A — changed-elsewhere with B\'s order, form closed; a new Modify order starts from it and succeeds', async ({ page, context, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    const first = await readOrder(request, orderId);
    const tabB = await context.newPage();
    await openOrder(page, orderId);
    await openOrder(tabB, orderId);

    await openModifyForm(tabB, orderId);
    await modifyForm(tabB).quantity.fill('2');
    await orderButtons(tabB).save.click();
    await expect(tabB.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    await tabB.close();
    const changedInB = await readOrder(request, orderId);
    expect(changedInB.version).not.toBe(first.version);

    const sent = recordRequests(page, isModification(orderId));
    await orderButtons(page).modify.click();
    await expect(modifyForm(page).quantity).toHaveValue('1'); // tab A still shows its old copy
    await modifyForm(page).quantity.fill('3');
    await orderButtons(page).save.click();

    const message = page.getByText(ORDER_TEXT.changedElsewhere, { exact: true });
    await expect(message).toBeVisible();
    await expect(message).toBeFocused();
    await expect(modifyHeading(page, orderId)).toHaveCount(0);
    await expect(detailHeading(page, orderId)).toBeVisible();
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
    expect(modificationBody(sent[0]!).expectedVersion).toBe(first.version);
    expect((await readOrder(request, orderId)).quantity).toBe(2); // nothing modified by A

    await orderButtons(page).modify.click();
    await expect(modifyForm(page).quantity).toHaveValue('2');
    await modifyForm(page).quantity.fill('3');
    await orderButtons(page).save.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    await expect(orderRow(page, 'Quantity')).toHaveText('3');
    expect(sent).toHaveLength(2);
    expect(modificationBody(sent[1]!)).toEqual({ quantity: 3, expectedVersion: changedInB.version });
  });

  test('AC-22: the bank executed part of the order between opening the form and saving — changed-elsewhere with Partly executed; nothing modified', async ({ page, request }) => {
    // Timing-dependent: the form must be read within 5 s of placement. The app is loaded first, the
    // order placed, then reached in-app (Refresh, entry, Modify order) to keep that short.
    await page.goto(ordersUrl());
    await expect(page.getByRole('heading', { name: ORDER_TEXT.listHeading, exact: true })).toBeVisible();
    const { orderId } = await placeAtMarketLimitBuy(request, 2);
    await orderButtons(page).refresh.click();
    await orderEntry(page, orderId).click();
    await orderButtons(page).modify.click();
    await expect(modifyHeading(page, orderId)).toBeVisible();
    await expect(modifyForm(page).quantity, 'the form was read while the order was still open (< 5 s after placement)').toHaveValue('2');

    const partly = await untilStatus(request, orderId, 'partially-executed');
    await modifyForm(page).quantity.fill('3');
    await orderButtons(page).save.click();

    await expect(page.getByText(ORDER_TEXT.changedElsewhere, { exact: true })).toBeVisible();
    await expect(orderRow(page, 'Status')).toHaveText('Partly executed');
    await expect(orderRow(page, 'Executed')).toHaveText(`${partly.executedQuantity} of 2`);
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
    await expect(page.getByText(NOTE.partly(partly.remainingQuantity), { exact: true })).toBeVisible();
    expect((await readOrder(request, orderId)).quantity).toBe(2);
  });

  test('AC-23: cancelled in tab B, then a modification saved in tab A — no longer open, Cancelled with its note, no actions', async ({ page, context, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    const tabB = await context.newPage();
    await openOrder(page, orderId);
    await openOrder(tabB, orderId);

    await orderButtons(tabB).cancel.click();
    await orderButtons(tabB).yesCancel.click();
    await expect(tabB.getByText(ORDER_TEXT.cancelled, { exact: true })).toBeVisible();
    await tabB.close();

    await orderButtons(page).modify.click();
    await modifyForm(page).quantity.fill('2');
    await orderButtons(page).save.click();
    const message = page.getByText(ORDER_TEXT.notChangeable, { exact: true });
    await expect(message).toBeVisible();
    await expect(message).toBeFocused();
    await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
    await expect(page.getByText(NOTE.cancelledBefore, { exact: true })).toBeVisible();
    await expect(orderButtons(page).modify).toHaveCount(0);
    await expect(orderButtons(page).cancel).toHaveCount(0);
  });
});

test.describe('Saving fails', () => {
  test('AC-24: a server error on save — error with Try again; lifted, Try again resends the same request and modifies', async ({ page, request }) => {
    const { orderId, price } = await placeOpenLimitBuy(request, 1);
    await openModifyForm(page, orderId);
    await modifyForm(page).quantity.fill('2');
    await modifyForm(page).limitPrice.fill(String(price + 1));
    const sent = recordRequests(page, isModification(orderId));

    await setScenario(page, 'server-error');
    await orderButtons(page).save.click();
    const error = page.getByText(ORDER_TEXT.saveError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    expect((await readOrder(request, orderId)).quantity).toBe(1);

    await setScenario(page, null);
    await orderButtons(page).tryAgain.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(modificationBody(sent[1]!)).toEqual(modificationBody(sent[0]!));
    expect(modificationBody(sent[0]!)).toMatchObject({ quantity: 2, price: price + 1 });
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
  });

  test('AC-24: a network failure on save — error with Try again; Try again resends the same request and modifies', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openModifyForm(page, orderId);
    await modifyForm(page).quantity.fill('2');
    const sent = recordRequests(page, isModification(orderId));

    await page.route(isOrderUrl(orderId), (route) => (route.request().method() === 'PATCH' ? route.abort('failed') : route.fallback()), { times: 1 });
    await orderButtons(page).save.click();
    await expect(page.getByText(ORDER_TEXT.saveError, { exact: true })).toBeVisible();

    await orderButtons(page).tryAgain.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(modificationBody(sent[1]!)).toEqual(modificationBody(sent[0]!));
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
  });

  test('BO-11/BO-12 (suggested): a modification with no answer in 15 s shows the save error; Try again modifies once', async ({ page, request }) => {
    // change-no-response holds the first modification for 30 s (compose) and changes nothing; the app gives up at 15 s.
    test.setTimeout(90_000);
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openModifyForm(page, orderId);
    await modifyForm(page).quantity.fill('2');
    const sent = recordRequests(page, isModification(orderId));

    await setScenario(page, 'change-no-response');
    const pressedAt = Date.now();
    await orderButtons(page).save.click();
    await expect(page.getByRole('status').filter({ hasText: ORDER_TEXT.saving })).toBeVisible();
    await expect(page.getByText(ORDER_TEXT.saveError, { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(Date.now() - pressedAt).toBeGreaterThanOrEqual(14_500);
    expect(Date.now() - pressedAt).toBeLessThan(29_000);

    await orderButtons(page).tryAgain.click();
    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    expect(sent.map((r) => modificationBody(r))).toEqual([modificationBody(sent[0]!), modificationBody(sent[0]!)]);
    expect((await readOrder(request, orderId)).quantity).toBe(2);
  });

  test('AC-25: a double click on Save change disables it and marks it busy, and sends exactly one PATCH', async ({ page, request }) => {
    const { orderId } = await placeOpenLimitBuy(request, 1);
    await openModifyForm(page, orderId);
    await modifyForm(page).quantity.fill('2');
    const sent = recordRequests(page, isModification(orderId));
    const { save } = orderButtons(page);

    await setScenario(page, 'slow');
    await save.dblclick();
    await expect(save).toBeDisabled();
    await expect(save).toHaveAttribute('aria-busy', 'true');

    await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeVisible();
    expect(sent).toHaveLength(1);
    await expect(orderRow(page, 'Quantity')).toHaveText('2');
  });
});
