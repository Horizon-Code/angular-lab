import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FinanceApi, FINANCE_REQUEST_TIMEOUT, financeRequestTimeout, OrderDraftRequest, RejectionReason } from '@lab/finance-data-access';
import {
  CASH_ACCOUNT,
  INSTRUMENTS,
  LIMIT_USD_DRAFT,
  MARKET_DRAFT,
  OTHER_PREVIEW_ID,
  PREVIEW_ID,
  preview,
  PROBLEM_NOT_FOUND,
  PROBLEM_SERVER_ERROR,
  previewOk,
  RATES,
  rejection,
  USD_LIMIT_PREVIEW,
} from '../testing/finance-fixtures';
import { OrderFlow } from './order-flow';
import { orderRoutes } from './order.routes';
import { REASON_TEXT } from './order-texts';

/**
 * Spec banking-review AC-1 – AC-4 and banking-review-server-preview T-8 (ticket
 * entry) and the creation part of T-9. Every HTTP call is answered by the test
 * through HttpTestingController: no mock API in the product.
 */
const PENDING = '/api/finance/orders/previews/pending';
const PREVIEWS = '/api/finance/orders/previews';
/** BR-12 is 15 s in the product (request-timeout.spec.ts); the timeout tests shorten it so they don't wait. */
const SHORT_TIMEOUT_MS = 200;
const waitPastTimeout = () => new Promise((resolve) => setTimeout(resolve, SHORT_TIMEOUT_MS + 50));

async function setup(url = '/', timeoutMs?: number) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: '', providers: [FinanceApi, OrderFlow], children: orderRoutes }]),
      provideHttpClient(withInterceptors([financeRequestTimeout])),
      provideHttpClientTesting(),
      ...(timeoutMs ? [{ provide: FINANCE_REQUEST_TIMEOUT, useValue: timeoutMs }] : []),
    ],
  });
  const harness = await RouterTestingHarness.create();
  const http = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  const el = harness.fixture.nativeElement as HTMLElement;
  document.body.appendChild(el);
  const text = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const button = (name: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      harness.fixture.detectChanges();
    }
  };
  /** Answers the three reads the ticket form needs. */
  const answerTicket = (instruments: readonly object[] = INSTRUMENTS) => {
    http.expectOne('/api/finance/instruments').flush([...instruments]);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
  };
  const answerNothingPending = () => http.expectOne(PENDING).flush(null, { status: 204, statusText: 'No Content' });
  const go = async (to: string) => {
    await harness.navigateByUrl(to);
    await settle();
  };
  await go(url);
  return { harness, http, router, el, text, button, settle, answerTicket, answerNothingPending, go };
}

afterEach(() => {
  // Every request a test triggers must be answered by that test.
  try {
    TestBed.inject(HttpTestingController).verify();
  } finally {
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
  }
});

const failures: [string, (req: TestRequest) => void][] = [
  ['a server error', (req) => req.flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' })],
  ['a network error', (req) => req.error(new ProgressEvent('error'))],
];

describe('TicketPage — the ticket loads from the API (slice 1)', () => {
  it('AC-1: shows a loading message and no form while the API answers', async () => {
    const { el, text, answerTicket, answerNothingPending, settle } = await setup();
    answerNothingPending();
    await settle();
    expect(text()).toContain('Loading instruments and your cash account…');
    expect(el.querySelector('form')).toBeNull();
    answerTicket();
  });

  it('AC-2: shows instruments, cash account and estimate from the API', async () => {
    const { el, text, answerTicket, answerNothingPending, settle } = await setup();
    answerNothingPending();
    answerTicket();
    await settle();
    const options = [...el.querySelectorAll('option')].map((o) => o.value);
    expect(options).toEqual(expect.arrayContaining(['VWCE', 'ACME', 'BRIT']));
    expect(text()).toContain('Cash account: Everyday account (EUR)');
    expect(text()).toContain('Estimated cost: 128.4 EUR');
  });

  it.each(failures)('AC-3: shows an error with Try again (not an empty ticket) on %s, and the ticket after a successful retry', async (_name, fail) => {
    const { http, el, text, button, answerTicket, answerNothingPending, settle } = await setup();
    answerNothingPending();
    fail(http.expectOne('/api/finance/instruments'));
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();
    expect(text()).toContain("We couldn't load your instruments and cash account.");
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();

    button('Try again')!.click();
    await settle();
    answerTicket();
    await settle();
    expect(el.querySelector('form')).not.toBeNull();
    expect(text()).not.toContain("We couldn't load");
    expect(document.activeElement?.textContent).toBe('Buy or sell');
  });

  it('AC-4: says there is nothing to trade when the API returns no instruments', async () => {
    const { el, text, answerTicket, answerNothingPending, settle } = await setup();
    answerNothingPending();
    answerTicket([]);
    await settle();
    expect(text()).toContain('There are no instruments available to trade right now.');
    expect(el.querySelector('form')).toBeNull();
  });
});

describe('TicketPage — entry: pending check and resume prompt (T-8)', () => {
  it('AC-29: shows "Buying power" with the value the server returned, and its hint', async () => {
    const { http, el, answerNothingPending, settle } = await setup();
    answerNothingPending();
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    // The server already subtracted the open limit buy's reservation (BR-9): the app shows it as received.
    http.expectOne('/api/finance/cash-account').flush({ ...CASH_ACCOUNT, available: { amount: 4414.07, currency: 'EUR' } });
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();
    const buyingPower = el.querySelector('.buying-power') as HTMLElement;
    expect(buyingPower.querySelector('.label')?.textContent).toBe('Buying power');
    expect(buyingPower.querySelector('strong')?.textContent).toBe('4,414.07 EUR');
    expect(buyingPower.querySelector('.hint')?.textContent).toBe('Cash available to buy, after your open buy orders.');
  });

  it('AC-14: checks for an order in progress, then shows the resume prompt without the ticket; Continue opens that review', async () => {
    const { http, router, el, text, button, answerTicket, settle } = await setup();
    expect(text()).toContain('Checking for an order in progress…');
    expect(el.querySelector('form')).toBeNull();

    http.expectOne(PENDING).flush(USD_LIMIT_PREVIEW);
    answerTicket();
    await settle();
    const validUntil = new Date(USD_LIMIT_PREVIEW.expiresAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    expect(text()).toContain('You have an order waiting for confirmation');
    expect(text()).toContain(`Buy 3 Acme Corp (USD), limit order. Estimated total 585.93 EUR. Valid until ${validUntil}.`);
    expect(text()).toContain('Do you want to continue with it or discard it?');
    expect(el.querySelector('form')).toBeNull();
    expect(router.url).toBe('/');
    expect(document.activeElement?.textContent?.trim()).toBe('You have an order waiting for confirmation');

    button('Continue')!.click();
    await settle();
    expect(router.url).toBe(`/review/${PREVIEW_ID}`);
    http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).flush(USD_LIMIT_PREVIEW);
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
  });

  it('AC-15: Discard deletes the preview on the server and shows an empty ticket', async () => {
    const { http, el, text, button, answerTicket, settle } = await setup();
    http.expectOne(PENDING).flush(USD_LIMIT_PREVIEW);
    answerTicket();
    await settle();

    button('Discard')!.click();
    await settle();
    const del = http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`);
    expect(del.request.method).toBe('DELETE');
    expect(text()).toContain('Discarding your order in progress…');
    expect(button('Discard')!.disabled).toBe(true);
    del.flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(text()).not.toContain('You have an order waiting for confirmation');
    const form = el.querySelector('form');
    expect(form).not.toBeNull();
    expect((el.querySelector('select') as HTMLSelectElement).value).toBe('VWCE');
    expect((el.querySelector('input[type="number"]') as HTMLInputElement).value).toBe('1');
  });

  it.each(failures)('AC-26: when the pending check fails (%s) it shows an error with Try again and no ticket; Try again repeats the check', async (_name, fail) => {
    const { http, el, text, button, answerTicket, answerNothingPending, settle } = await setup();
    fail(http.expectOne(PENDING));
    answerTicket();
    await settle();
    expect(text()).toContain("We couldn't check whether you have an order in progress.");
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();

    button('Try again')!.click();
    await settle();
    answerNothingPending();
    await settle();
    expect(el.querySelector('form')).not.toBeNull();
  });

  it('AC-27: when discarding fails it shows an error with Try again and keeps the prompt', async () => {
    const { http, el, text, button, answerTicket, settle } = await setup();
    http.expectOne(PENDING).flush(USD_LIMIT_PREVIEW);
    answerTicket();
    await settle();

    button('Discard')!.click();
    await settle();
    http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(text()).toContain("We couldn't discard your order in progress.");
    expect(text()).toContain('You have an order waiting for confirmation');
    expect(button('Continue')).toBeDefined();
    expect(el.querySelector('form')).toBeNull();

    button('Try again')!.click();
    await settle();
    expect(http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).request.method).toBe('DELETE');
  });

  it('AC-23: the review step without an id requests no preview and shows the ticket after the pending check', async () => {
    const { http, router, el, answerTicket, answerNothingPending, settle } = await setup('/review');
    expect(router.url).toBe('/');
    http.expectNone((req) => req.url.startsWith(PREVIEWS) && !req.url.endsWith('/pending'));
    answerNothingPending();
    answerTicket();
    await settle();
    expect(el.querySelector('form')).not.toBeNull();
  });
});

describe('TicketPage — creating the preview (T-9)', () => {
  async function readyTicket(timeoutMs?: number) {
    const ctx = await setup('/', timeoutMs);
    ctx.answerNothingPending();
    ctx.answerTicket();
    await ctx.settle();
    return ctx;
  }

  async function fillAcmeLimit(ctx: Awaited<ReturnType<typeof setup>>) {
    const select = ctx.el.querySelector('select') as HTMLSelectElement;
    select.value = 'ACME';
    select.dispatchEvent(new Event('change'));
    await ctx.settle();
    const type = ctx.el.querySelectorAll('select')[1] as HTMLSelectElement;
    type.value = 'limit';
    type.dispatchEvent(new Event('change'));
    await ctx.settle();
    const [qty, price] = [...ctx.el.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
    qty.value = '3';
    qty.dispatchEvent(new Event('input'));
    price.value = '210.5';
    price.dispatchEvent(new Event('input'));
    await ctx.settle();
  }

  it('AC-5: Review order sends the draft, shows "Checking your order with the bank…" and opens a review URL carrying only the opaque id', async () => {
    const ctx = await readyTicket();
    await fillAcmeLimit(ctx);
    ctx.button('Review order')!.click();
    await ctx.settle();

    const create = ctx.http.expectOne(PREVIEWS);
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual(LIMIT_USD_DRAFT);
    expect(ctx.text()).toContain('Checking your order with the bank…');
    expect(document.activeElement?.textContent).toBe('Buy or sell'); // not lost with the pressed button
    create.flush(previewOk(USD_LIMIT_PREVIEW));
    await ctx.settle();

    expect(ctx.router.url).toBe(`/review/${PREVIEW_ID}`);
    for (const orderData of ['ACME', '210', '3', '585', 'limit', 'buy']) expect(ctx.router.url).not.toContain(orderData);
    expect(ctx.text()).toContain('Loading your order review…');
    ctx.http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).flush(USD_LIMIT_PREVIEW);
    ctx.http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await ctx.settle();
    expect(ctx.text()).toContain('Step 2 of 3: Review');
  });

  it('AC-6: when the buying-power check warned, the review is still requested and shown', async () => {
    const ctx = await readyTicket();
    const qty = ctx.el.querySelector('input[type="number"]') as HTMLInputElement;
    qty.value = '100';
    qty.dispatchEvent(new Event('input'));
    await ctx.settle();
    expect(ctx.el.querySelector('.warning')?.textContent).toContain('short');

    ctx.button('Review order')!.click();
    await ctx.settle();
    const create = ctx.http.expectOne(PREVIEWS);
    expect(create.request.body).toEqual({ ...MARKET_DRAFT, quantity: 100 });
    create.flush(previewOk(preview({ draft: { ...MARKET_DRAFT, quantity: 100 } })));
    await ctx.settle();
    ctx.http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).flush(preview({ draft: { ...MARKET_DRAFT, quantity: 100 } }));
    ctx.http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await ctx.settle();
    expect(ctx.text()).toContain('Step 2 of 3: Review');
    expect(ctx.button('Confirm order')).toBeDefined();
  });

  const previewReasons: RejectionReason[] = ['insufficient-funds', 'market-closed', 'invalid-price', 'position-exceeded'];
  it.each(previewReasons)('AC-9: a %s rejection shows the reason and Back to ticket keeps every entry', async (reason) => {
    const ctx = await readyTicket();
    await fillAcmeLimit(ctx);
    ctx.button('Review order')!.click();
    await ctx.settle();
    ctx.http.expectOne(PREVIEWS).flush(rejection(reason));
    await ctx.settle();

    expect(ctx.text()).toContain('The bank did not accept your order');
    expect(ctx.text()).toContain(REASON_TEXT[reason]);
    expect(ctx.el.querySelector('[role="alert"]')).not.toBeNull();
    expect(ctx.el.querySelector('form')).toBeNull();
    expect(document.activeElement?.textContent).toBe('The bank did not accept your order');

    ctx.button('Back to ticket')!.click();
    await ctx.settle();
    expectTicketShows(ctx.el, LIMIT_USD_DRAFT);
  });

  it.each(failures)('AC-10: on %s creating the preview it shows the error with Try again and Back to ticket; Try again then shows the review', async (_name, fail) => {
    const ctx = await readyTicket();
    ctx.button('Review order')!.click();
    await ctx.settle();
    fail(ctx.http.expectOne(PREVIEWS));
    await ctx.settle();
    expect(ctx.text()).toContain("We couldn't check your order with the bank.");
    expect(ctx.el.querySelector('[role="alert"]')).not.toBeNull();
    expect(ctx.button('Back to ticket')).toBeDefined();

    ctx.button('Try again')!.click();
    await ctx.settle();
    const again = ctx.http.expectOne(PREVIEWS);
    expect(again.request.body).toEqual(MARKET_DRAFT);
    again.flush(previewOk());
    await ctx.settle();
    ctx.http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).flush(preview());
    ctx.http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await ctx.settle();
    expect(ctx.text()).toContain('Step 2 of 3: Review');
  });

  it('AC-10: Back to ticket after a failed creation returns to the ticket with the entries kept', async () => {
    const ctx = await readyTicket();
    await fillAcmeLimit(ctx);
    ctx.button('Review order')!.click();
    await ctx.settle();
    ctx.http.expectOne(PREVIEWS).error(new ProgressEvent('error'));
    await ctx.settle();
    ctx.button('Back to ticket')!.click();
    await ctx.settle();
    expectTicketShows(ctx.el, LIMIT_USD_DRAFT);
  });

  it('BR-12: creating the preview gives up when the server does not answer in time, with the creation error', async () => {
    const ctx = await readyTicket(SHORT_TIMEOUT_MS);
    ctx.button('Review order')!.click();
    await ctx.settle();
    const create = ctx.http.expectOne(PREVIEWS);
    expect(ctx.text()).toContain('Checking your order with the bank…');
    await waitPastTimeout();
    await ctx.settle();
    expect(create.cancelled).toBe(true);
    expect(ctx.text()).toContain("We couldn't check your order with the bank.");
  });

  it('AC-18: a new review from the ticket gets a new id; the old id then reads as not found', async () => {
    const ctx = await readyTicket();
    ctx.button('Review order')!.click();
    await ctx.settle();
    ctx.http.expectOne(PREVIEWS).flush(previewOk(preview({ previewId: OTHER_PREVIEW_ID })));
    await ctx.settle();
    expect(ctx.router.url).toBe(`/review/${OTHER_PREVIEW_ID}`);
    ctx.http.expectOne(`${PREVIEWS}/${OTHER_PREVIEW_ID}`).flush(preview({ previewId: OTHER_PREVIEW_ID }));
    ctx.http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await ctx.settle();

    await ctx.go(`/review/${PREVIEW_ID}`);
    ctx.http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`).flush(PROBLEM_NOT_FOUND, { status: 404, statusText: 'Not Found' });
    await ctx.settle();
    expect(ctx.text()).toContain("We couldn't find this order review. It may have been discarded or replaced by a newer one.");
  });
});

/** The ticket form shows exactly the entries of `draft`. */
function expectTicketShows(el: HTMLElement, draft: OrderDraftRequest): void {
  expect(el.querySelector('form')).not.toBeNull();
  const [symbol, type] = [...el.querySelectorAll('select')] as HTMLSelectElement[];
  expect(symbol.value).toBe(draft.symbol);
  expect(type.value).toBe(draft.type);
  expect((el.querySelector(`input[type="radio"][value="${draft.side}"]`) as HTMLInputElement).checked).toBe(true);
  const [qty, price] = [...el.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
  expect(qty.value).toBe(String(draft.quantity));
  if (draft.price !== undefined) expect(price.value).toBe(String(draft.price));
}
