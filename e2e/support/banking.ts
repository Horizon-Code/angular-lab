import { test as base, expect, type APIRequestContext, type Locator, type Page, type Request } from '@playwright/test';

/**
 * Support for the banking E2E suite. Every text here is copied EXACTLY from the
 * specs (banking-review.md "States"; banking-review-server-preview.md "States"
 * and "Reason texts"): a change of wording must break a test.
 *
 * Demo stack must be fresh (see playwright.config.ts): one demo client, 5,000 EUR,
 * every placed buy reserves cash for the rest of the run.
 */

export const API = '/api/finance';
export const TICKET = '/finance/banking';

export const TEXT = {
  // Ticket (slice 1)
  ticketLoading: 'Loading instruments and your cash account…',
  ticketLoadError: "We couldn't load your instruments and cash account.",
  ticketEmpty: 'There are no instruments available to trade right now.',
  buyingPowerLabel: 'Buying power',
  buyingPowerHint: 'Cash available to buy, after your open buy orders.',
  // Ticket entry (slice 2)
  pendingChecking: 'Checking for an order in progress…',
  pendingCheckError: "We couldn't check whether you have an order in progress.",
  resumeHeading: 'You have an order waiting for confirmation',
  resumeQuestion: 'Do you want to continue with it or discard it?',
  discardError: "We couldn't discard your order in progress.",
  // Creating and reading the preview
  creating: 'Checking your order with the bank…',
  createError: "We couldn't check your order with the bank.",
  reviewLoading: 'Loading your order review…',
  reviewLoadError: "We couldn't load your order review.",
  kidText: 'Before you confirm, read the Key Information Document for this product.',
  kidCheckbox: 'I have read the Key Information Document (KID) and accept it.',
  // Confirmation
  placing: 'Placing your order…',
  placeError: "We couldn't confirm whether your order was placed.",
  placed: 'Order placed',
  alreadyPlaced: 'This order has already been placed',
  rejectedHeading: 'The bank did not accept your order',
  expired: 'This order review has expired. Review your order again to get a current price.',
  notFound: "We couldn't find this order review. It may have been discarded or replaced by a newer one.",
} as const;

export type RejectionReason = 'insufficient-funds' | 'market-closed' | 'invalid-price' | 'position-exceeded' | 'price-changed';

export const REASON_TEXT: Readonly<Record<RejectionReason, string>> = {
  'insufficient-funds': "You don't have enough buying power for this order.",
  'market-closed': 'The market for this instrument is closed. You can place the order when it opens.',
  'invalid-price': 'The bank did not accept the price of this order. Check the limit or stop price.',
  'position-exceeded': 'You are trying to sell more than you can sell from this position.',
  'price-changed': 'The price has changed since you reviewed this order. Review it again to see the new total.',
};

/** Demo instruments (server seed data, V2__demo_data.sql). */
export const INSTRUMENT_NAME = {
  VWCE: 'Global equity ETF (EUR)',
  ACME: 'Acme Corp (USD)',
  BRIT: 'British Utilities (London, quoted in pence)',
} as const;
export type DemoSymbol = keyof typeof INSTRUMENT_NAME;

// ── URLs ───────────────────────────────────────────────────────────────────

const withScenario = (path: string, scenario?: string) => (scenario ? `${path}?scenario=${encodeURIComponent(scenario)}` : path);
export const ticketUrl = (scenario?: string) => withScenario(TICKET, scenario);
export const reviewUrl = (previewId: string, scenario?: string) => withScenario(`${TICKET}/review/${previewId}`, scenario);

/** `/finance/banking/review/{id}` or `…/review/{id}/documents`, optionally with `?scenario=`. */
export const REVIEW_URL = /\/finance\/banking\/review\/([A-Za-z0-9_-]+)(\/documents)?(\?.*)?$/;
export const TICKET_URL = /\/finance\/banking(\?.*)?$/;

export function previewIdOf(page: Page): string {
  const match = REVIEW_URL.exec(page.url());
  if (!match?.[1]) throw new Error(`Not on a review URL: ${page.url()}`);
  return match[1];
}

/**
 * Puts `?scenario=<name>` (or removes it, with null) in the CURRENT page URL
 * without reloading or navigating. This is the mechanism AGENTS.md declares
 * ("`?scenario=<name>` in the page URL forwards it"): the app's
 * `forwardLabScenario` interceptor reads `location.search` when each request is
 * sent. It is needed because the flow's own navigations (ticket → review,
 * Continue, Back to ticket, review → documents) drop the query string, so a
 * scenario in the first URL never reaches the requests made after the first
 * in-app navigation (reported in the hand-off). `history.state` is kept so the
 * Angular router's back/forward handling is untouched.
 */
export async function setScenario(page: Page, scenario: string | null): Promise<void> {
  await page.evaluate((name) => {
    const url = new URL(location.href);
    // The app remembers the last ?scenario= for the page's lifetime (so in-app navigation keeps it);
    // "no scenario" is therefore spelled 'accepted', the server's normal behaviour.
    url.searchParams.set('scenario', name ?? 'accepted');
    history.replaceState(history.state, '', url);
  }, scenario);
}

// ── Server state through the API (cleanup and observation, never to fake answers) ──

/**
 * Changes need finance's CSRF token (phase 5): the FINANCE_XSRF cookie echoed in X-FINANCE-XSRF,
 * as the app's HttpClient does. A read first makes sure the cookie is current.
 */
export async function csrfHeader(request: APIRequestContext): Promise<Record<string, string>> {
  await request.get(`${API}/session`);
  const token = (await request.storageState()).cookies.find((c) => c.name === 'FINANCE_XSRF')?.value;
  expect(token, 'FINANCE_XSRF cookie (is the suite signed in?)').toBeTruthy();
  return { 'X-FINANCE-XSRF': token ?? '' };
}

/** BR-7: one pending preview per client. Each test starts without one. */
export async function discardPendingPreview(request: APIRequestContext): Promise<void> {
  const pending = await request.get(`${API}/orders/previews/pending`);
  if (pending.status() === 204) return;
  expect(pending.status(), 'pending check before the test').toBe(200);
  const { previewId } = (await pending.json()) as { previewId: string };
  const deleted = await request.delete(`${API}/orders/previews/${previewId}`, { headers: await csrfHeader(request) });
  expect([204, 404, 409], 'discarding the pending preview before the test').toContain(deleted.status());
}

export async function pendingPreviewId(request: APIRequestContext): Promise<string | null> {
  const pending = await request.get(`${API}/orders/previews/pending`);
  if (pending.status() === 204) return null;
  expect(pending.status()).toBe(200);
  return ((await pending.json()) as { previewId: string }).previewId;
}

export async function previewExpiresAt(request: APIRequestContext, previewId: string): Promise<string> {
  const read = await request.get(`${API}/orders/previews/${previewId}`);
  expect(read.status()).toBe(200);
  return ((await read.json()) as { expiresAt: string }).expiresAt;
}

/** The buying power the server returns (BR-9), in cents of the cash account currency. */
export async function buyingPowerCents(request: APIRequestContext): Promise<number> {
  const response = await request.get(`${API}/cash-account`);
  expect(response.ok()).toBe(true);
  const { available } = (await response.json()) as { available: { amount: number } };
  return Math.round(available.amount * 100);
}

// ── Money and time as the app shows them ──────────────────────────────────────

/** `1,650.20 EUR` (spec "States": two decimals and the currency code; the app's locale is en-US). */
export function formatMoney(cents: number, currency = 'EUR'): string {
  const amount = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
  return `${amount} ${currency}`;
}

/** `1,650.20 EUR` → 165020. */
export function centsOf(text: string): number {
  const match = /(-?[\d,]+\.\d{2})/.exec(text);
  if (!match?.[1]) throw new Error(`No amount in "${text}"`);
  return Math.round(Number(match[1].replaceAll(',', '')) * 100);
}

/** `HH:mm` in the browser's time zone (playwright.config.ts sets it to Europe/Madrid). */
export function hhmm(isoInstant: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Madrid' }).format(
    new Date(isoInstant),
  );
}

// ── Observing requests (what the app sent; answers always come from the server) ──

const path = (request: Request) => new URL(request.url()).pathname;

export const isPendingCheck = (r: Request) => r.method() === 'GET' && path(r) === `${API}/orders/previews/pending`;
export const isPreviewCreation = (r: Request) => r.method() === 'POST' && path(r) === `${API}/orders/previews`;
export const isPreviewRead = (r: Request) =>
  r.method() === 'GET' && path(r).startsWith(`${API}/orders/previews/`) && path(r) !== `${API}/orders/previews/pending`;
export const isConfirmation = (r: Request) => r.method() === 'POST' && path(r) === `${API}/orders`;

/** Collects every request the page sends that matches `filter`, from now on. */
export function recordRequests(page: Page, filter: (r: Request) => boolean): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => {
    if (filter(r)) seen.push(r);
  });
  return seen;
}

export const confirmationBody = (r: Request) => r.postDataJSON() as { previewId: string; consentAccepted: boolean };

/** URL predicates for `page.route` (network failures only, AGENTS.md). */
export const urlIs = (pathname: string) => (url: URL) => url.pathname === pathname;
export const isPreviewReadUrl = (url: URL) =>
  url.pathname.startsWith(`${API}/orders/previews/`) && url.pathname !== `${API}/orders/previews/pending`;

// ── Screens ──────────────────────────────────────────────────────────────────

export function ticketForm(page: Page) {
  return {
    instrument: page.getByRole('combobox', { name: /^Instrument/ }),
    orderType: page.getByRole('combobox', { name: /^Order type/ }),
    quantity: page.getByRole('spinbutton', { name: /^Quantity/ }),
    price: page.getByRole('spinbutton', { name: /(Limit|Stop) price/ }),
    buy: page.getByRole('radio', { name: 'Buy', exact: true }),
    sell: page.getByRole('radio', { name: 'Sell', exact: true }),
    reviewOrder: page.getByRole('button', { name: 'Review order' }),
  };
}

export interface DraftInput {
  readonly symbol?: DemoSymbol;
  readonly side?: 'buy' | 'sell';
  readonly type?: 'market' | 'limit' | 'stop';
  readonly quantity?: number;
  /** As typed, e.g. '128.4'. */
  readonly price?: string;
}

export async function fillTicket(page: Page, draft: DraftInput): Promise<void> {
  const form = ticketForm(page);
  if (draft.symbol) await form.instrument.selectOption(draft.symbol);
  if (draft.side) await (draft.side === 'buy' ? form.buy : form.sell).check();
  if (draft.type) await form.orderType.selectOption(draft.type);
  if (draft.quantity !== undefined) await form.quantity.fill(String(draft.quantity));
  if (draft.price !== undefined) await form.price.fill(draft.price);
}

/** The ticket's entries equal `draft` (BR-6 exception, BR-11 "draft kept"). */
export async function expectTicketShows(page: Page, draft: Required<Pick<DraftInput, 'symbol' | 'side' | 'type' | 'quantity'>> & DraftInput) {
  const form = ticketForm(page);
  await expect(form.reviewOrder).toBeVisible();
  await expect(form.instrument).toHaveValue(draft.symbol);
  await expect(draft.side === 'buy' ? form.buy : form.sell).toBeChecked();
  await expect(form.orderType).toHaveValue(draft.type);
  await expect(form.quantity).toHaveValue(String(draft.quantity));
  if (draft.price !== undefined) await expect(form.price).toHaveValue(draft.price);
  else await expect(form.price).toHaveCount(0);
}

/** An empty ticket: the defaults (first instrument, buy, market, quantity 1). */
export async function expectEmptyTicket(page: Page) {
  await expectTicketShows(page, { symbol: 'VWCE', side: 'buy', type: 'market', quantity: 1 });
}

export const resumeHeading = (page: Page) => page.getByRole('heading', { name: TEXT.resumeHeading });

/** Opens the ticket (no pending preview expected) and waits for the form. */
export async function openTicket(page: Page, scenario?: string): Promise<void> {
  await page.goto(ticketUrl(scenario));
  await expect(ticketForm(page).reviewOrder).toBeVisible();
  await expect(resumeHeading(page)).toHaveCount(0);
}

/**
 * The real path: ticket → entries → Review order → review step of a new preview.
 * Returns the preview id from the URL. History afterwards: [ticket, review].
 */
export async function createPreview(page: Page, draft: DraftInput = {}, scenario?: string): Promise<string> {
  await openTicket(page, scenario);
  await fillTicket(page, draft);
  await ticketForm(page).reviewOrder.click();
  await expect(page).toHaveURL(REVIEW_URL);
  await expect(page.getByText(/^Step 2 of [34]: Review$/)).toBeVisible();
  return previewIdOf(page);
}

/** The value of one row of the review ("Instrument", "Estimated total"…). */
export function reviewValue(page: Page, label: string): Locator {
  return page.locator('dl div').filter({ has: page.locator('dt').getByText(label, { exact: true }) }).locator('dd');
}

export const validUntil = (page: Page) => page.getByText(/^Valid until \d{2}:\d{2}$/);

export function buttons(page: Page) {
  return {
    confirm: page.getByRole('button', { name: 'Confirm order' }),
    continue: page.getByRole('button', { name: 'Continue' }),
    discard: page.getByRole('button', { name: 'Discard' }),
    tryAgain: page.getByRole('button', { name: 'Try again' }),
    backToTicket: page.getByRole('button', { name: 'Back to ticket' }),
    back: page.getByRole('button', { name: 'Back', exact: true }),
  };
}

/** "Order placed" / "This order has already been placed" with its reference and status. Returns the reference. */
export async function expectOutcome(page: Page, heading: string, status: 'Open' | 'Executed' = 'Open'): Promise<string> {
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  const reference = page.getByText(/^Reference: \S+$/);
  await expect(reference).toHaveCount(1);
  await expect(page.getByText(`Status: ${status}`, { exact: true })).toBeVisible();
  await expect(buttons(page).confirm).toHaveCount(0);
  return ((await reference.textContent()) ?? '').trim().replace(/^Reference: /, '');
}

export async function expectRejected(page: Page, reason: RejectionReason): Promise<void> {
  const heading = page.getByRole('heading', { name: TEXT.rejectedHeading });
  await expect(heading).toBeVisible();
  await expect(page.getByText(REASON_TEXT[reason], { exact: true })).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(buttons(page).backToTicket).toBeVisible();
}

/**
 * Every test starts from a known server state: no pending preview for the demo
 * client (BR-7), so the ticket opens without the resume prompt.
 */
export const test = base.extend<{ noPendingPreview: void }>({
  noPendingPreview: [
    async ({ request }, use) => {
      await discardPendingPreview(request);
      await use();
    },
    { auto: true },
  ],
});

export { expect };
