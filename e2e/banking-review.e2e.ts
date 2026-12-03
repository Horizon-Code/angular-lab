/**
 * Creating and reading the server-side preview: the review step, the documents step and every
 * entry case of the review URL. specs/banking-review-server-preview.md AC-5 – AC-10, AC-13,
 * AC-17, AC-23, AC-24, AC-28. Demo stack must be fresh: see playwright.config.ts.
 */
import {
  API,
  buttons,
  confirmationBody,
  createPreview,
  expect,
  expectOutcome,
  expectRejected,
  expectTicketShows,
  fillTicket,
  hhmm,
  INSTRUMENT_NAME,
  isConfirmation,
  isPendingCheck,
  isPreviewCreation,
  isPreviewRead,
  isPreviewReadUrl,
  openTicket,
  pendingPreviewId,
  previewExpiresAt,
  previewIdOf,
  recordRequests,
  resumeHeading,
  REVIEW_URL,
  reviewUrl,
  reviewValue,
  setScenario,
  test,
  TEXT,
  TICKET,
  ticketForm,
  ticketUrl,
  urlIs,
  validUntil,
  type RejectionReason,
} from './support/banking';

test.describe('Review', () => {
  test('AC-5: Review order checks with the bank, then shows the review by an opaque id with every row and the exchange rate', async ({ page, request }) => {
    await openTicket(page);
    await fillTicket(page, { symbol: 'ACME', side: 'buy', type: 'limit', quantity: 1, price: '212' });
    // `slow` keeps the bank's check on screen long enough to see it (~1.5 s).
    await setScenario(page, 'slow');
    await ticketForm(page).reviewOrder.click();
    await expect(page.getByRole('status').filter({ hasText: TEXT.creating })).toHaveText(TEXT.creating);

    await expect(page).toHaveURL(REVIEW_URL);
    const url = new URL(page.url());
    const previewId = previewIdOf(page);
    // The URL's only order-related part is one opaque id segment (BR-1).
    expect(url.pathname).toBe(`${TICKET}/review/${previewId}`);
    expect([...url.searchParams.keys()].filter((k) => k !== 'scenario')).toEqual([]);
    expect(previewId.length).toBeGreaterThanOrEqual(22); // ≥ 128 bits, URL-safe (API contract)
    for (const orderData of ['ACME', 'Acme', 'limit', '212', '195.04', '196.54']) expect(page.url()).not.toContain(orderData);

    await expect(page.getByText('Step 2 of 3: Review', { exact: true })).toBeVisible();
    await expect(reviewValue(page, 'Instrument')).toHaveText(`${INSTRUMENT_NAME.ACME} (ACME)`);
    await expect(reviewValue(page, 'Side')).toHaveText('Buy');
    await expect(reviewValue(page, 'Quantity')).toHaveText('1');
    await expect(reviewValue(page, 'Order type')).toHaveText('Limit');
    await expect(reviewValue(page, 'Limit price')).toHaveText('212.00 USD');
    // Server pricing: 212 USD × 0.92 = 195.04 EUR; fee 0.1 %, minimum 1.50 EUR; total = value + fee.
    await expect(reviewValue(page, 'Estimated value')).toHaveText('195.04 EUR');
    await expect(reviewValue(page, 'Fees')).toHaveText('1.50 EUR');
    await expect(reviewValue(page, 'Estimated total')).toHaveText('196.54 EUR');
    await expect(reviewValue(page, 'Exchange rate')).toHaveText('1 USD = 0.920000 EUR');
    await expect(validUntil(page)).toHaveText(`Valid until ${hhmm(await previewExpiresAt(request, previewId))}`);
    await expect(buttons(page).confirm).toBeEnabled();
    await expect(buttons(page).backToTicket).toBeEnabled();
  });

  test('AC-5: an instrument in the cash account currency shows no exchange rate and no price row at market', async ({ page }) => {
    await createPreview(page, { symbol: 'VWCE', type: 'market', quantity: 1 });
    await expect(reviewValue(page, 'Order type')).toHaveText('Market');
    await expect(reviewValue(page, 'Estimated total')).toHaveText('129.90 EUR');
    await expect(page.locator('dt').getByText('Exchange rate', { exact: true })).toHaveCount(0);
    await expect(page.locator('dt').getByText(/^(Limit|Stop) price$/)).toHaveCount(0);
  });

  test('AC-6: the buying-power warning does not block Review order; the bank is asked and its answer is shown', async ({ page }) => {
    // NOTE (suggested criterion / spec gap): against the lab server the bank always refuses what the
    // ticket warned about (it prices fees in and checks the same buying power), and no scenario makes
    // it accept an insufficient-funds draft. So E2E proves the half it can: the warning does not block,
    // the preview is requested, and the server's decision is shown. "Review shown normally" stays covered
    // by the component test (ticket-page.spec.ts).
    await openTicket(page);
    await fillTicket(page, { symbol: 'VWCE', type: 'market', quantity: 50 }); // 6,420 EUR > 5,000 EUR demo cash
    await expect(page.locator('p.warning', { hasText: 'You can still continue' })).toContainText(/Your cash looks about [\d.,]+ EUR short\./);
    const form = ticketForm(page);
    await expect(form.reviewOrder).toBeEnabled();
    const creation = page.waitForRequest((r) => isPreviewCreation(r));
    await form.reviewOrder.click();
    expect((await creation).postDataJSON()).toMatchObject({ symbol: 'VWCE', side: 'buy', type: 'market', quantity: 50 });
    await expectRejected(page, 'insufficient-funds');
  });

  test('AC-7: consent required — Step 2 of 4 with Continue, documents Step 3 of 4, Confirm disabled until ticked, request carries consentAccepted', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 1 }, 'requires-consent');
    const { confirm, continue: cont, back } = buttons(page);

    await expect(page.getByText('Step 2 of 4: Review', { exact: true })).toBeVisible();
    await expect(cont).toBeVisible();
    await expect(confirm).toHaveCount(0);

    await cont.click();
    await expect(page).toHaveURL(new RegExp(`${TICKET}/review/${previewId}/documents$`));
    await expect(page.getByText('Step 3 of 4: Documents', { exact: true })).toBeVisible();
    await expect(page.getByText(TEXT.kidText, { exact: true })).toBeVisible();
    const kid = page.getByRole('checkbox', { name: TEXT.kidCheckbox });
    await expect(kid).not.toBeChecked();
    await expect(confirm).toBeDisabled();
    await expect(back).toBeEnabled();

    await kid.check();
    await expect(confirm).toBeEnabled();
    const sent = page.waitForRequest(isConfirmation);
    await confirm.click();
    expect(confirmationBody(await sent)).toEqual({ previewId, consentAccepted: true });
    await expectOutcome(page, TEXT.placed);
    await expect(page.getByText('Step 4 of 4: Confirmation', { exact: true })).toBeVisible();
  });

  test('AC-8: no consent — Step 2 of 3, Confirm order on the review, no documents step', async ({ page }) => {
    await createPreview(page, { quantity: 1 });
    await expect(page.getByText('Step 2 of 3: Review', { exact: true })).toBeVisible();
    await expect(buttons(page).confirm).toBeEnabled();
    await expect(buttons(page).continue).toHaveCount(0);
    await expect(page.getByText(/Step \d of 4/)).toHaveCount(0);
    await expect(page.getByText(/Documents/)).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
  });

  for (const reason of ['insufficient-funds', 'market-closed', 'invalid-price', 'position-exceeded'] as const satisfies readonly RejectionReason[]) {
    test(`AC-9: a preview rejected with ${reason} shows the reason; Back to ticket keeps every entry`, async ({ page }) => {
      const draft = { symbol: 'ACME', side: 'buy', type: 'limit', quantity: 2, price: '210.5' } as const;
      await openTicket(page, `rejected:${reason}`);
      await fillTicket(page, draft);
      await ticketForm(page).reviewOrder.click();
      await expectRejected(page, reason);
      await expect(page).toHaveURL(new RegExp(`${TICKET}(\\?.*)?$`)); // no preview, no review URL

      await buttons(page).backToTicket.click();
      await expectTicketShows(page, draft);
      await expect(resumeHeading(page)).toHaveCount(0);
    });
  }

  test('AC-10: creating the preview fails with a server error — error with Try again and Back to ticket; Try again shows the review', async ({ page }) => {
    await openTicket(page);
    await fillTicket(page, { quantity: 2 });
    await setScenario(page, 'server-error');
    await ticketForm(page).reviewOrder.click();
    const error = page.getByText(TEXT.createError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(buttons(page).tryAgain).toBeEnabled();
    await expect(buttons(page).backToTicket).toBeEnabled();

    await setScenario(page, null);
    await buttons(page).tryAgain.click();
    await expect(page).toHaveURL(REVIEW_URL);
    await expect(reviewValue(page, 'Quantity')).toHaveText('2');
  });

  test('AC-10: creating the preview fails on the network — Back to ticket keeps the entries, and the next try shows the review', async ({ page }) => {
    await openTicket(page);
    await fillTicket(page, { quantity: 2 });
    await page.route(urlIs(`${API}/orders/previews`), (route) => route.abort('failed'), { times: 1 });
    await ticketForm(page).reviewOrder.click();
    await expect(page.getByText(TEXT.createError, { exact: true })).toBeVisible();
    await expect(buttons(page).tryAgain).toBeEnabled();

    await buttons(page).backToTicket.click();
    await expectTicketShows(page, { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 2 });
    await ticketForm(page).reviewOrder.click();
    await expect(page).toHaveURL(REVIEW_URL);
    await expect(reviewValue(page, 'Quantity')).toHaveText('2');
  });
});

test.describe('Reload, expiry and the entry contract', () => {
  test('AC-13: reloading the review shows the loading message, then the same preview, numbers and expiry; no new preview', async ({ page, request }) => {
    const previewId = await createPreview(page, { quantity: 2 });
    const rows = ['Instrument', 'Quantity', 'Estimated value', 'Fees', 'Estimated total'];
    const before = await Promise.all(rows.map((r) => reviewValue(page, r).textContent()));
    const expiry = await validUntil(page).textContent();
    const created = recordRequests(page, isPreviewCreation);

    // `slow` on the reloaded URL keeps "Loading your order review…" up for ~1.5 s.
    await setScenario(page, 'slow');
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: TEXT.reviewLoading })).toHaveText(TEXT.reviewLoading);
    await expect(validUntil(page)).toHaveText(expiry ?? '');
    for (const [i, row] of rows.entries()) await expect(reviewValue(page, row)).toHaveText(before[i] ?? '');
    expect(previewIdOf(page)).toBe(previewId);
    expect(created).toHaveLength(0);
    expect(await pendingPreviewId(request)).toBe(previewId);
  });

  test('AC-13: reloading the documents step with the box ticked shows it again unticked', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 1 }, 'requires-consent');
    await buttons(page).continue.click();
    const kid = page.getByRole('checkbox', { name: TEXT.kidCheckbox });
    await kid.check();
    await expect(buttons(page).confirm).toBeEnabled();
    const created = recordRequests(page, isPreviewCreation);

    await setScenario(page, 'slow');
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: TEXT.reviewLoading })).toHaveText(TEXT.reviewLoading);
    await expect(page.getByText('Step 3 of 4: Documents', { exact: true })).toBeVisible();
    await expect(kid).not.toBeChecked();
    await expect(buttons(page).confirm).toBeDisabled();
    expect(previewIdOf(page)).toBe(previewId);
    expect(created).toHaveLength(0);
  });

  test('AC-17: an expired preview is not offered; its review URL says expired and Back to ticket restores the draft', async ({ page }) => {
    const draft = { symbol: 'VWCE', side: 'buy', type: 'limit', quantity: 3, price: '127' } as const;
    const previewId = await createPreview(page, draft);

    // `preview-expired`: the pending check answers 204 and reading/confirming answers 410 with the draft.
    await page.goto(ticketUrl('preview-expired'));
    await expect(ticketForm(page).reviewOrder).toBeVisible();
    await expect(resumeHeading(page)).toHaveCount(0);

    await page.goto(reviewUrl(previewId, 'preview-expired'));
    const expired = page.getByText(TEXT.expired, { exact: true });
    await expect(expired).toBeVisible();
    await expect(expired).toBeFocused();
    await expect(buttons(page).confirm).toHaveCount(0);
    await buttons(page).backToTicket.click();
    await expectTicketShows(page, draft);
    await expect(resumeHeading(page)).toHaveCount(0);
  });

  test('AC-17: pressing Confirm order on a review left open past expiry says expired and Back to ticket restores the draft', async ({ page }) => {
    const draft = { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 3 } as const;
    await createPreview(page, draft);
    await setScenario(page, 'preview-expired');
    await buttons(page).confirm.click();
    await expect(page.getByText(TEXT.expired, { exact: true })).toBeVisible();
    await buttons(page).backToTicket.click();
    await expectTicketShows(page, draft);
  });

  test('AC-23: the review step without an id requests no preview and shows the ticket after the pending check', async ({ page }) => {
    const reads = recordRequests(page, isPreviewRead);
    const checks = recordRequests(page, isPendingCheck);
    await page.goto(`${TICKET}/review`);
    await expect(page).toHaveURL(new RegExp(`${TICKET}$`));
    await expect(ticketForm(page).reviewOrder).toBeVisible();
    expect(checks.length).toBeGreaterThanOrEqual(1);
    expect(reads).toHaveLength(0);
  });

  test('AC-24: an unknown, malformed or other client\'s id shows the same not-found message, Back to ticket and no order data', async ({ page }) => {
    const realId = await createPreview(page, { quantity: 1 });
    const cases = [
      reviewUrl('Zz9unknownPreviewId00000'), // well-formed, never issued → 404
      reviewUrl('not-a-valid-id!'), // fails the id pattern → 400
      reviewUrl(realId, 'preview-not-found'), // as the server answers for another client's id → 404
    ];
    const messages: string[] = [];
    for (const url of cases) {
      await page.goto(url);
      const alert = page.getByRole('alert');
      await expect(alert.getByText(TEXT.notFound, { exact: true })).toBeVisible();
      await expect(alert.getByText(TEXT.notFound, { exact: true })).toBeFocused();
      await expect(buttons(page).backToTicket).toBeVisible();
      await expect(buttons(page).confirm).toHaveCount(0);
      await expect(page.locator('dl')).toHaveCount(0);
      for (const orderData of ['Estimated total', 'VWCE', INSTRUMENT_NAME.VWCE, 'Valid until', 'Step ']) {
        await expect(page.getByText(orderData)).toHaveCount(0);
      }
      messages.push(((await alert.textContent()) ?? '').trim());
    }
    expect(new Set(messages).size).toBe(1);
  });

  test('AC-28: reading the preview fails with a server error — error with Try again; Try again reads it again', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 2 });
    const reads = recordRequests(page, isPreviewRead);
    await page.goto(reviewUrl(previewId, 'preview-load-error'));
    const error = page.getByText(TEXT.reviewLoadError, { exact: true });
    await expect(error).toBeVisible();
    await expect(error).toBeFocused();
    await expect(page.locator('dl')).toHaveCount(0);
    await expect(buttons(page).confirm).toHaveCount(0);

    const before = reads.length;
    await setScenario(page, null);
    await buttons(page).tryAgain.click();
    await expect(reviewValue(page, 'Quantity')).toHaveText('2');
    expect(reads.length).toBeGreaterThan(before);
  });

  test('AC-28: reading the preview fails on the network — error with Try again; Try again shows the review', async ({ page }) => {
    const previewId = await createPreview(page, { quantity: 2 });
    await page.route(isPreviewReadUrl, (route) => route.abort('failed'), { times: 1 });
    await page.goto(reviewUrl(previewId));
    await expect(page.getByText(TEXT.reviewLoadError, { exact: true })).toBeVisible();
    await buttons(page).tryAgain.click();
    await expect(reviewValue(page, 'Quantity')).toHaveText('2');
    expect(previewIdOf(page)).toBe(previewId);
  });
});
