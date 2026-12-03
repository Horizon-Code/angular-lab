/**
 * Leaving and coming back: the resume prompt, discarding, continuing into a refusal, and
 * replacing a pending preview. specs/banking-review-server-preview.md AC-14 – AC-16, AC-18.
 * Demo stack must be fresh: see playwright.config.ts.
 */
import {
  buttons,
  createPreview,
  expect,
  expectEmptyTicket,
  expectRejected,
  expectTicketShows,
  INSTRUMENT_NAME,
  pendingPreviewId,
  previewIdOf,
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
  ticketUrl,
  validUntil,
  fillTicket,
} from './support/banking';

test.describe('Reload and resuming', () => {
  test('AC-14: coming back before expiry checks for an order, shows the prompt with its summary, waits, and Continue opens the same preview', async ({ page }) => {
    const previewId = await createPreview(page, { symbol: 'VWCE', type: 'market', quantity: 2 });
    const total = ((await reviewValue(page, 'Estimated total').textContent()) ?? '').trim();
    const expiry = ((await validUntil(page).textContent()) ?? '').trim().replace(/^Valid until /, '');

    // Leave the flow, then open the ticket again. `slow` keeps the pending check on screen (~1.5 s).
    await page.goto('/');
    await page.goto(ticketUrl('slow'));
    await expect(page.getByRole('status').filter({ hasText: TEXT.pendingChecking })).toHaveText(TEXT.pendingChecking);
    await expect(ticketForm(page).reviewOrder).toHaveCount(0);

    await expect(resumeHeading(page)).toBeVisible();
    await expect(resumeHeading(page)).toBeFocused();
    await expect(page.getByText(`Buy 2 ${INSTRUMENT_NAME.VWCE}, market order. Estimated total ${total}. Valid until ${expiry}.`, { exact: true })).toBeVisible();
    await expect(page.getByText(TEXT.resumeQuestion, { exact: true })).toBeVisible();
    await expect(buttons(page).continue).toBeEnabled();
    await expect(buttons(page).discard).toBeEnabled();
    // Nothing happens until the client chooses: no ticket, no navigation.
    await expect(ticketForm(page).reviewOrder).toHaveCount(0);
    await expect(page).toHaveURL(TICKET_URL);

    await buttons(page).continue.click();
    await expect(page).toHaveURL(REVIEW_URL);
    expect(previewIdOf(page)).toBe(previewId);
    await expect(reviewValue(page, 'Quantity')).toHaveText('2');
    await expect(reviewValue(page, 'Estimated total')).toHaveText(total);
  });

  test('AC-15: Discard deletes the preview, shows an empty ticket, no prompt next time, and the old review URL is not found', async ({ page, request }) => {
    const previewId = await createPreview(page, { symbol: 'ACME', type: 'market', quantity: 2 });

    await page.goto(TICKET);
    await expect(resumeHeading(page)).toBeVisible();
    await buttons(page).discard.click();
    await expectEmptyTicket(page);
    await expect(resumeHeading(page)).toHaveCount(0);
    expect(await pendingPreviewId(request)).toBeNull();

    await page.goto(TICKET);
    await expectEmptyTicket(page);
    await expect(resumeHeading(page)).toHaveCount(0);

    await page.goto(reviewUrl(previewId));
    await expect(page.getByText(TEXT.notFound, { exact: true })).toBeVisible();
    await buttons(page).backToTicket.click();
    await expectEmptyTicket(page);
    await expect(resumeHeading(page)).toHaveCount(0);
  });

  for (const reason of ['price-changed', 'insufficient-funds'] as const) {
    test(`AC-16: continued from the prompt and refused at confirmation (${reason}) — reason shown, Back to ticket restores the draft, no prompt afterwards`, async ({ page, request }) => {
      const draft = { symbol: 'VWCE', side: 'buy', type: 'limit', quantity: 2, price: '128' } as const;
      const previewId = await createPreview(page, draft);

      // A new visit: the prompt, then Continue.
      await page.goto(TICKET);
      await expect(resumeHeading(page)).toBeVisible();
      await buttons(page).continue.click();
      await expect(page).toHaveURL(REVIEW_URL);
      expect(previewIdOf(page)).toBe(previewId);
      await expect(buttons(page).confirm).toBeEnabled();

      // The bank re-validates at confirmation and refuses. (Continue's navigation dropped any
      // ?scenario= from the ticket URL, so it is put on the review URL here; see setScenario.)
      await setScenario(page, `confirm-rejected:${reason}`);
      await buttons(page).confirm.click();
      await expectRejected(page, reason);

      await buttons(page).backToTicket.click();
      await expectTicketShows(page, draft);
      await expect(resumeHeading(page)).toHaveCount(0);

      // The refused preview is used up: nothing is pending, so no prompt.
      expect(await pendingPreviewId(request)).toBeNull();
      await page.goto(TICKET);
      await expect(ticketForm(page).reviewOrder).toBeVisible();
      await expect(resumeHeading(page)).toHaveCount(0);
    });
  }

  test('AC-18: Back to ticket from preview A shows its draft without a prompt; a new review B replaces A; a fresh page offers only B', async ({ page, context }) => {
    const draftA = { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 4 } as const;
    const idA = await createPreview(page, draftA);

    await buttons(page).backToTicket.click();
    await expect(page).toHaveURL(TICKET_URL);
    await expectTicketShows(page, draftA);
    await expect(resumeHeading(page)).toHaveCount(0);

    await fillTicket(page, { symbol: 'BRIT' });
    await ticketForm(page).reviewOrder.click();
    await expect(page).toHaveURL(REVIEW_URL);
    const idB = previewIdOf(page);
    expect(idB).not.toBe(idA);
    await expect(reviewValue(page, 'Instrument')).toHaveText(`${INSTRUMENT_NAME.BRIT} (BRIT)`);

    await page.goto(reviewUrl(idA));
    await expect(page.getByText(TEXT.notFound, { exact: true })).toBeVisible();

    const fresh = await context.newPage();
    await fresh.goto(TICKET);
    await expect(resumeHeading(fresh)).toBeVisible();
    // Substring match on the paragraph: an anchored RegExp never matched this text in CI (see sensor log).
    await expect(fresh.locator('p', { hasText: `Buy 4 ${INSTRUMENT_NAME.BRIT}, market order.` })).toBeVisible();
    await expect(fresh.getByText(new RegExp(escapeRegExp(INSTRUMENT_NAME.VWCE)))).toHaveCount(0);
    await buttons(fresh).continue.click();
    await expect(fresh).toHaveURL(REVIEW_URL);
    expect(previewIdOf(fresh)).toBe(idB);
    await fresh.close();
  });

  test("AC-18: the browser's back button from the review shows the draft without a prompt", async ({ page }) => {
    const draft = { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 4 } as const;
    await createPreview(page, draft);
    await page.goBack();
    await expect(page).toHaveURL(TICKET_URL);
    await expectTicketShows(page, draft);
    await expect(resumeHeading(page)).toHaveCount(0);
  });
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
