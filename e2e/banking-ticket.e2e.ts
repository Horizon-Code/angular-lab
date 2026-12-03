/**
 * Ticket loading and ticket entry, against the real finance-bff (faults profile).
 * specs/banking-review.md AC-1 – AC-4; specs/banking-review-server-preview.md AC-26, AC-27, AC-29.
 * Demo stack must be fresh: see playwright.config.ts.
 */
import {
  API,
  buttons,
  buyingPowerCents,
  createPreview,
  expect,
  expectOutcome,
  fillTicket,
  formatMoney,
  centsOf,
  isPendingCheck,
  openTicket,
  pendingPreviewId,
  recordRequests,
  resumeHeading,
  reviewValue,
  setScenario,
  test,
  TEXT,
  TICKET,
  ticketForm,
  ticketUrl,
  urlIs,
} from './support/banking';

test.describe('Ticket loads from the API (slice 1)', () => {
  test('AC-1: while the API is slow, a loading message is shown and no form fields yet', async ({ page }) => {
    const form = ticketForm(page);

    // Opening with `slow`: every call (the pending check included) takes ~1.5 s. Whatever loading
    // message is up, no form field may be shown until the data arrives.
    await page.goto(ticketUrl('slow'));
    const loading = page.getByRole('status').filter({ hasText: new RegExp(`${TEXT.pendingChecking}|${TEXT.ticketLoading}`) });
    await expect(loading).toBeVisible();
    await expect(form.instrument).toHaveCount(0);
    await expect(form.quantity).toHaveCount(0);
    await expect(form.reviewOrder).toHaveCount(0);
    await expect(form.reviewOrder).toBeVisible();

    // The exact ticket loading text: with `slow` on page open the pending check (same 1.5 s) usually
    // hides it, so start a slow load of the ticket data alone — a first load that fails on the
    // network, then Try again with `slow` in the URL.
    await page.route(urlIs(`${API}/instruments`), (route) => route.abort('failed'), { times: 1 });
    await page.goto(TICKET);
    await expect(page.getByText(TEXT.ticketLoadError, { exact: true })).toBeVisible();
    await setScenario(page, 'slow');
    await buttons(page).tryAgain.click();
    const ticketLoading = page.getByRole('status').filter({ hasText: TEXT.ticketLoading });
    await expect(ticketLoading).toHaveText(TEXT.ticketLoading);
    await expect(form.instrument).toHaveCount(0);
    await expect(form.quantity).toHaveCount(0);
    await expect(form.reviewOrder).toHaveCount(0);
    await expect(form.reviewOrder).toBeVisible();
    await expect(ticketLoading).toHaveCount(0);
  });

  test('AC-2: instruments, cash account, buying power and estimate come from the API', async ({ page, request }) => {
    const instruments = (await (await request.get(`${API}/instruments`)).json()) as { symbol: string; name: string; price: number; currency: string }[];
    const cash = (await (await request.get(`${API}/cash-account`)).json()) as { name: string; available: { amount: number; currency: string } };
    expect(instruments.length).toBeGreaterThan(0);

    await openTicket(page);
    const form = ticketForm(page);

    await expect(form.instrument.getByRole('option')).toHaveCount(instruments.length);
    for (const i of instruments) {
      await expect(form.instrument.getByRole('option', { name: `${i.symbol} — ${i.name}`, exact: true })).toHaveCount(1);
    }
    await expect(page.getByText(`Cash account: ${cash.name}.`)).toBeVisible();
    await expect(page.getByText(TEXT.buyingPowerLabel, { exact: true })).toBeVisible();
    await expect(page.getByText(formatMoney(Math.round(cash.available.amount * 100), cash.available.currency), { exact: true })).toBeVisible();
    await expect(page.getByText(TEXT.buyingPowerHint, { exact: true })).toBeVisible();

    // The estimate uses the API's last price: first instrument, market, quantity 3.
    const first = instruments[0]!;
    await fillTicket(page, { quantity: 3 });
    const estimate = Math.round(first.price * 3 * 100) / 100;
    await expect(page.getByText(`${estimate} ${first.currency}`, { exact: true })).toBeVisible();
  });

  test('AC-3: a failing API shows an error with Try again, never an empty ticket; Try again loads the ticket', async ({ page }) => {
    const form = ticketForm(page);

    // Server error: every call answers 500. The pending check is the first thing to fail (AC-26 wording).
    await page.goto(ticketUrl('server-error'));
    await expect(page.getByText(TEXT.pendingCheckError, { exact: true })).toBeVisible();
    await expect(form.reviewOrder).toHaveCount(0);
    // The server recovers; the pending check passes, the ticket data had failed: its error, not an empty ticket.
    await setScenario(page, null);
    await buttons(page).tryAgain.click();
    await expect(page.getByText(TEXT.ticketLoadError, { exact: true })).toBeVisible();
    await expect(buttons(page).tryAgain).toBeVisible();
    await expect(form.reviewOrder).toHaveCount(0);
    await expect(page.getByText(TEXT.ticketEmpty)).toHaveCount(0);
    await buttons(page).tryAgain.click();
    await expect(form.reviewOrder).toBeVisible();
    await expect(form.instrument.getByRole('option')).not.toHaveCount(0);

    // Network failure on one of the reads.
    await page.route(urlIs(`${API}/cash-account`), (route) => route.abort('failed'), { times: 1 });
    await page.goto(TICKET);
    await expect(page.getByText(TEXT.ticketLoadError, { exact: true })).toBeVisible();
    await expect(form.reviewOrder).toHaveCount(0);
    await buttons(page).tryAgain.click();
    await expect(form.reviewOrder).toBeVisible();
  });

  test('AC-4: no instruments shows the empty message, not a form', async ({ page }) => {
    await page.goto(ticketUrl('empty'));
    await expect(page.getByText(TEXT.ticketEmpty, { exact: true })).toBeVisible();
    await expect(ticketForm(page).reviewOrder).toHaveCount(0);
    await expect(ticketForm(page).instrument).toHaveCount(0);
  });
});

test.describe('Ticket entry: pending check, discard, buying power (slice 2)', () => {
  test('AC-26: a failed pending check shows an error with Try again and no ticket; Try again repeats the check', async ({ page }) => {
    const form = ticketForm(page);
    const checks = recordRequests(page, isPendingCheck);

    await page.goto(ticketUrl('pending-check-error'));
    const error = page.getByText(TEXT.pendingCheckError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(form.reviewOrder).toHaveCount(0);
    await expect(resumeHeading(page)).toHaveCount(0);

    // Try again repeats the check (still failing).
    const before = checks.length;
    await buttons(page).tryAgain.click();
    await expect.poll(() => checks.length).toBeGreaterThan(before);
    await expect(error).toBeVisible();
    await expect(form.reviewOrder).toHaveCount(0);

    // The server recovers: Try again shows the ticket.
    await setScenario(page, null);
    await buttons(page).tryAgain.click();
    await expect(form.reviewOrder).toBeVisible();

    // Network failure on the pending check.
    await page.route(urlIs(`${API}/orders/previews/pending`), (route) => route.abort('failed'), { times: 1 });
    await page.goto(TICKET);
    await expect(error).toBeVisible();
    await expect(form.reviewOrder).toHaveCount(0);
    await buttons(page).tryAgain.click();
    await expect(form.reviewOrder).toBeVisible();
  });

  test('AC-27: when discarding fails, an error with Try again is shown, the prompt stays and the preview is still offered', async ({ page, request }) => {
    const previewId = await createPreview(page, { quantity: 2 });

    await page.goto(ticketUrl('discard-error'));
    await expect(resumeHeading(page)).toBeVisible();
    await buttons(page).discard.click();
    const error = page.getByText(TEXT.discardError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(buttons(page).tryAgain).toBeVisible();
    await expect(resumeHeading(page)).toBeVisible();
    await expect(buttons(page).continue).toBeEnabled();
    await expect(buttons(page).discard).toBeEnabled();
    await expect(ticketForm(page).reviewOrder).toHaveCount(0);

    expect(await pendingPreviewId(request)).toBe(previewId);
    await page.goto(TICKET);
    await expect(resumeHeading(page)).toBeVisible();
  });

  test('AC-29: after a limit buy is placed and still open, Buying power shows the previous value minus its estimated total', async ({ page, request }) => {
    const before = await buyingPowerCents(request);
    await openTicket(page);
    await expect(page.getByText(formatMoney(before), { exact: true })).toBeVisible();

    await fillTicket(page, { symbol: 'VWCE', side: 'buy', type: 'limit', quantity: 1, price: '128.4' });
    await ticketForm(page).reviewOrder.click();
    await expect(page.getByText('Step 2 of 3: Review', { exact: true })).toBeVisible();
    const total = centsOf((await reviewValue(page, 'Estimated total').textContent()) ?? '');
    await buttons(page).confirm.click();
    await expectOutcome(page, TEXT.placed, 'Open');

    await page.goto(TICKET);
    await expect(ticketForm(page).reviewOrder).toBeVisible();
    await expect(page.getByText(TEXT.buyingPowerLabel, { exact: true })).toBeVisible();
    await expect(page.getByText(formatMoney(before - total), { exact: true })).toBeVisible();
    await expect(page.getByText(TEXT.buyingPowerHint, { exact: true })).toBeVisible();
    expect(await buyingPowerCents(request)).toBe(before - total);
  });
});
