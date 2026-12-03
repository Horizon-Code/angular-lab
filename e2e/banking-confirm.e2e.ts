/**
 * Confirmation: single request, busy state, failures and retries with the same preview id,
 * confirm-time refusals, two tabs, coming back to a confirmed preview, and the browser's back
 * button while placing. specs/banking-review-server-preview.md AC-11, AC-12, AC-19 – AC-22, AC-25.
 * Demo stack must be fresh: see playwright.config.ts.
 */
import {
  API,
  buttons,
  buyingPowerCents,
  centsOf,
  confirmationBody,
  createPreview,
  expect,
  expectOutcome,
  expectRejected,
  expectTicketShows,
  fillTicket,
  INSTRUMENT_NAME,
  isConfirmation,
  isPendingCheck,
  openTicket,
  recordRequests,
  resumeHeading,
  REVIEW_URL,
  reviewUrl,
  reviewValue,
  setScenario,
  test,
  TEXT,
  TICKET,
  TICKET_URL,
  ticketForm,
  urlIs,
} from './support/banking';

test.describe('Confirmation', () => {
  test('AC-11: Confirm order shows Placing, sends exactly one request with the preview id, then Order placed with reference and status', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 1 });
    const sent = recordRequests(page, isConfirmation);
    const { confirm } = buttons(page);

    // `slow` keeps "Placing your order…" on screen (~1.5 s).
    await setScenario(page, 'slow');
    await confirm.click();
    await expect(page.getByRole('status').filter({ hasText: TEXT.placing })).toHaveText(TEXT.placing);
    await expect(confirm).toBeDisabled();
    await expect(confirm).toHaveAttribute('aria-busy', 'true');

    await expectOutcome(page, TEXT.placed, 'Open');
    await expect(page.getByRole('heading', { name: TEXT.placed })).toBeFocused();
    await expect(page.getByText('Step 3 of 3: Confirmation', { exact: true })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(confirmationBody(sent[0]!)).toEqual({ previewId, consentAccepted: false });
  });

  test('AC-12: the confirmation answers a server error — error with Try again; Try again sends the same id and shows Order placed', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 1 });
    const sent = recordRequests(page, isConfirmation);

    // `place-server-error`: the first confirmation of this preview answers 500 without placing.
    await setScenario(page, 'place-server-error');
    await buttons(page).confirm.click();
    const error = page.getByText(TEXT.placeError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(buttons(page).confirm).toHaveCount(0);

    await buttons(page).tryAgain.click();
    await expectOutcome(page, TEXT.placed);
    expect(sent.map((r) => confirmationBody(r).previewId)).toEqual([previewId, previewId]);
  });

  test('AC-12: the confirmation fails on the network — Try again sends the same id and shows Order placed', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 1 });
    const sent = recordRequests(page, isConfirmation);
    await page.route(urlIs(`${API}/orders`), (route) => route.abort('failed'), { times: 1 });

    await buttons(page).confirm.click();
    await expect(page.getByText(TEXT.placeError, { exact: true })).toBeVisible();
    await buttons(page).tryAgain.click();
    await expectOutcome(page, TEXT.placed);
    expect(sent.map((r) => confirmationBody(r).previewId)).toEqual([previewId, previewId]);
  });

  test('AC-12: the order was placed but the answer was lost — Try again shows This order has already been placed with that one order', async ({ page, request }) => {
    const previewId = await createPreview(page, { quantity: 1 });
    const total = centsOf((await reviewValue(page, 'Estimated total').textContent()) ?? '');
    const before = await buyingPowerCents(request);
    const sent = recordRequests(page, isConfirmation);

    // `place-error-after-placing`: the first confirmation places the order, then answers 500.
    await setScenario(page, 'place-error-after-placing');
    await buttons(page).confirm.click();
    await expect(page.getByText(TEXT.placeError, { exact: true })).toBeVisible();

    await buttons(page).tryAgain.click();
    await expectOutcome(page, TEXT.alreadyPlaced, 'Open');
    expect(sent.map((r) => confirmationBody(r).previewId)).toEqual([previewId, previewId]);
    // One order only: one reservation.
    expect(await buyingPowerCents(request)).toBe(before - total);
  });
});

test.describe('Concurrency and failures at confirmation', () => {
  test('AC-19: a double click on Confirm order disables it and marks it busy, sends one request, and shows one reference', async ({ page }) => {
    await createPreview(page, { quantity: 1 });
    const sent = recordRequests(page, isConfirmation);
    const { confirm } = buttons(page);

    await setScenario(page, 'slow');
    await confirm.dblclick();
    await expect(confirm).toBeDisabled();
    await expect(confirm).toHaveAttribute('aria-busy', 'true');

    await expectOutcome(page, TEXT.placed);
    expect(sent).toHaveLength(1);
  });

  test('AC-20: the market closed in between — the market-closed reason is shown, Back to ticket keeps the draft, no order is placed', async ({ page, request }) => {
    const draft = { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 2 } as const;
    await createPreview(page, draft);
    const before = await buyingPowerCents(request);

    await setScenario(page, 'confirm-rejected:market-closed');
    await buttons(page).confirm.click();
    await expectRejected(page, 'market-closed');
    expect(await buyingPowerCents(request)).toBe(before); // nothing reserved: no order

    await buttons(page).backToTicket.click();
    await expectTicketShows(page, draft);
  });

  test('AC-21: no answer within 15 s shows the confirmation error; Try again sends the same id and shows the server\'s answer', async ({ page }) => {
    // place-no-response holds the first confirmation for 30 s; the app gives up at 15 s (BR-12).
    test.setTimeout(90_000);
    const previewId = await createPreview(page, { quantity: 1 });
    const sent = recordRequests(page, isConfirmation);

    await setScenario(page, 'place-no-response');
    const pressedAt = Date.now();
    await buttons(page).confirm.click();
    await expect(page.getByRole('status').filter({ hasText: TEXT.placing })).toHaveText(TEXT.placing);
    const error = page.getByText(TEXT.placeError, { exact: true });
    await expect(error).toBeVisible({ timeout: 30_000 });
    // It is the app's 15 s timeout, not an early failure (and not the server's 30 s answer).
    expect(Date.now() - pressedAt).toBeGreaterThanOrEqual(14_500);
    expect(Date.now() - pressedAt).toBeLessThan(29_000);
    await expect(error).toBeFocused();

    // The first request did not place the order, so the retry places it.
    await buttons(page).tryAgain.click();
    await expectOutcome(page, TEXT.placed);
    expect(sent.map((r) => confirmationBody(r).previewId)).toEqual([previewId, previewId]);
  });

  test('AC-22: two tabs on the same review — the first places the order, the second gets already placed with the same reference; one order only', async ({ page, context, request }) => {
    const previewId = await createPreview(page, { quantity: 1 });
    const total = centsOf((await reviewValue(page, 'Estimated total').textContent()) ?? '');
    const second = await context.newPage();
    await second.goto(reviewUrl(previewId));
    await expect(second.getByText('Step 2 of 3: Review', { exact: true })).toBeVisible();
    await expect(buttons(second).confirm).toBeEnabled();
    const before = await buyingPowerCents(request);

    await buttons(page).confirm.click();
    const reference = await expectOutcome(page, TEXT.placed, 'Open');

    await buttons(second).confirm.click();
    const sameReference = await expectOutcome(second, TEXT.alreadyPlaced, 'Open');
    expect(sameReference).toBe(reference);
    // Exactly one order exists: exactly one reservation of this preview's total (BR-9).
    expect(await buyingPowerCents(request)).toBe(before - total);
    await second.close();
  });

  test('AC-25: a confirmed preview\'s review URL, on reload or via the back button, shows already placed and no Confirm order', async ({ page }) => {
    await createPreview(page, { quantity: 1 });
    await buttons(page).confirm.click();
    const reference = await expectOutcome(page, TEXT.placed);

    await page.reload();
    expect(await expectOutcome(page, TEXT.alreadyPlaced, 'Open')).toBe(reference);

    await page.goto(TICKET);
    await expect(ticketForm(page).reviewOrder).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(REVIEW_URL);
    expect(await expectOutcome(page, TEXT.alreadyPlaced, 'Open')).toBe(reference);
  });

  test("Back while placing (reviewer, BR-6/AC-18 guard): the browser's back button while Confirm is in flight runs the pending check, never restores the draft", async ({ page }) => {
    // Reached in-app from the ticket, so the history is [ticket, review] and Back is a router navigation.
    await openTicket(page);
    await fillTicket(page, { symbol: 'VWCE', type: 'market', quantity: 2 });
    await ticketForm(page).reviewOrder.click();
    await expect(page).toHaveURL(REVIEW_URL);
    await expect(buttons(page).confirm).toBeEnabled();

    // place-no-response: the confirmation stays in flight (the server answers only after 30 s, without placing).
    await setScenario(page, 'place-no-response');
    await buttons(page).confirm.click();
    await expect(page.getByRole('status').filter({ hasText: TEXT.placing })).toBeVisible();

    const checks = recordRequests(page, isPendingCheck);
    await page.goBack();
    await expect(page).toHaveURL(TICKET_URL);
    // The pending check ran and offers the (still pending) preview; the draft is not restored into a form.
    await expect(resumeHeading(page)).toBeVisible();
    await expect(page.getByText(new RegExp(`^Buy 2 ${INSTRUMENT_NAME.VWCE.replace(/[()]/g, '\\$&')}, market order\\.`))).toBeVisible();
    await expect(ticketForm(page).reviewOrder).toHaveCount(0);
    await expect(ticketForm(page).quantity).toHaveCount(0);
    expect(checks.length).toBeGreaterThanOrEqual(1);
  });
});
