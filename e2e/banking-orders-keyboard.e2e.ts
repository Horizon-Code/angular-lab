/**
 * Keyboard only and focus: list → detail → cancel confirmation → Keep order → cancel; detail →
 * modify form → blocked save → 422 → success → Back to order. specs/banking-orders.md AC-32, AC-33.
 * Against the real stack; demo stack must be fresh: see playwright.config.ts.
 */
import { REASON_TEXT, setScenario } from './support/banking';
import {
  CHECK_TEXT,
  detailHeading,
  modifyForm,
  modifyHeading,
  ORDER_TEXT,
  orderButtons,
  orderEntries,
  orderEntry,
  orderRow,
  ordersUrl,
  openOrder,
} from './support/orders';
import { escapeRegExp, expect, placeOpenLimitBuy, tabTo, test } from './support/order-setup';

test('AC-32: with the keyboard only — Tab reaches every order link, Enter opens the detail, the cancel confirmation takes and gives back focus, Enter cancels', async ({ page, request }) => {
  const { orderId } = await placeOpenLimitBuy(request, 1);
  await page.goto(ordersUrl());
  const entries = orderEntries(page);
  await expect(entries.first()).toContainText(`Reference: ${orderId}`); // the newest order is first

  // Tab reaches the first order link, then each following one in turn.
  await tabTo(page, entries.first());
  const count = await entries.count();
  for (let i = 1; i < count; i++) {
    await page.keyboard.press('Tab');
    await expect(entries.nth(i)).toBeFocused();
  }
  for (let i = count - 1; i > 0; i--) await page.keyboard.press('Shift+Tab');
  await expect(orderEntry(page, orderId)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(detailHeading(page, orderId)).toBeVisible();

  const { cancel, keep, yesCancel } = orderButtons(page);
  const cancelHeading = page.getByRole('heading', { name: ORDER_TEXT.cancelHeading });
  await tabTo(page, cancel);
  await page.keyboard.press('Enter');
  await expect(cancelHeading).toBeFocused();

  await tabTo(page, keep);
  await page.keyboard.press('Enter');
  await expect(cancelHeading).toHaveCount(0);
  await expect(cancel).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(cancelHeading).toBeFocused();
  await tabTo(page, yesCancel);
  await page.keyboard.press('Enter');
  await expect(page.getByText(ORDER_TEXT.cancelled, { exact: true })).toBeFocused();
  await expect(orderRow(page, 'Status')).toHaveText('Cancelled');
});

test('AC-33: with the keyboard only — Modify order focuses its heading; a blocked save focuses the field and announces why; a 422 focuses its heading; a save focuses the message; Back to order focuses the detail heading', async ({ page, request }) => {
  const { orderId } = await placeOpenLimitBuy(request, 1);
  await openOrder(page, orderId);
  const form = modifyForm(page);
  const { modify, save, backToOrder } = orderButtons(page);

  await tabTo(page, modify);
  await page.keyboard.press('Enter');
  await expect(modifyHeading(page, orderId)).toBeFocused();

  // Blocked save: focus on the invalid field, its message tied to it (announced with the field).
  await tabTo(page, form.quantity);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('0');
  await tabTo(page, save);
  await page.keyboard.press('Enter');
  await expect(form.quantity).toBeFocused();
  await expect(form.quantity).toHaveAccessibleDescription(new RegExp(escapeRegExp(CHECK_TEXT.quantityNotPositive)));

  // The bank refuses: focus on its heading.
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('2');
  await setScenario(page, 'rejected:market-closed');
  await tabTo(page, save);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: ORDER_TEXT.rejectedHeading })).toBeFocused();
  await expect(page.getByText(REASON_TEXT['market-closed'], { exact: true })).toBeVisible();

  // Saved: focus on the message.
  await setScenario(page, null);
  await tabTo(page, save);
  await page.keyboard.press('Enter');
  await expect(page.getByText(ORDER_TEXT.modified, { exact: true })).toBeFocused();
  await expect(orderRow(page, 'Quantity')).toHaveText('2');

  // Back to order: the detail, focus on its heading.
  await tabTo(page, modify);
  await page.keyboard.press('Enter');
  await expect(modifyHeading(page, orderId)).toBeFocused();
  await tabTo(page, backToOrder);
  await page.keyboard.press('Enter');
  await expect(detailHeading(page, orderId)).toBeFocused();
  await expect(modifyHeading(page, orderId)).toHaveCount(0);
});
