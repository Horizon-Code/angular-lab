import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FinanceApi, FINANCE_REQUEST_TIMEOUT, financeRequestTimeout, OrderDraftRequest, Preview, RejectionReason } from '@lab/finance-data-access';
import {
  CASH_ACCOUNT,
  CONSENT_PREVIEW,
  INSTRUMENTS,
  LIMIT_USD_DRAFT,
  MARKET_DRAFT,
  ORDER_ACCEPTED,
  ORDER_ID,
  PREVIEW_ID,
  preview,
  PROBLEM_MALFORMED,
  PROBLEM_NOT_FOUND,
  PROBLEM_SERVER_ERROR,
  problemAlreadyPlaced,
  problemAlreadyRejected,
  problemExpired,
  RATES,
  rejection,
  USD_LIMIT_PREVIEW,
} from '../testing/finance-fixtures';
import { OrderFlow } from './order-flow';
import { orderRoutes } from './order.routes';
import { REASON_TEXT } from './order-texts';

/**
 * Spec banking-review-server-preview T-9 (review by preview id) and T-10
 * (confirmation). Every HTTP call is answered by the test through
 * HttpTestingController, as AGENTS.md "Failure scenarios" declares.
 */
/** Stands for any page outside the banking flow. */
@Component({ template: '<p>Elsewhere</p>' })
class Elsewhere {}

const PREVIEWS = '/api/finance/orders/previews';
const ORDERS = '/api/finance/orders';
const REVIEW_URL = `/review/${PREVIEW_ID}`;
/** BR-12 is 15 s in the product (request-timeout.spec.ts); the timeout tests shorten it so they don't wait. */
const SHORT_TIMEOUT_MS = 200;
const waitPastTimeout = () => new Promise((resolve) => setTimeout(resolve, SHORT_TIMEOUT_MS + 50));

const NOT_FOUND_TEXT = "We couldn't find this order review. It may have been discarded or replaced by a newer one.";
const EXPIRED_TEXT = 'This order review has expired. Review your order again to get a current price.';
const PLACE_ERROR_TEXT = "We couldn't confirm whether your order was placed.";

async function setup(timeoutMs?: number) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: '', providers: [FinanceApi, OrderFlow], children: orderRoutes },
        { path: 'elsewhere', component: Elsewhere },
      ]),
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
  const row = (label: string) =>
    [...el.querySelectorAll('dl div')].find((r) => r.querySelector('dt')?.textContent?.trim() === label)?.querySelector('dd')?.textContent?.trim();
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      harness.fixture.detectChanges();
    }
  };
  const go = async (url: string) => {
    await harness.navigateByUrl(url);
    await settle();
  };
  /** Answers the reads of the review step: the preview by id (with `answer`) and the instruments. */
  const answerReview = async (answer: (req: TestRequest) => void, id = PREVIEW_ID, instruments = true) => {
    answer(http.expectOne(`${PREVIEWS}/${id}`));
    if (instruments) http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await settle();
  };
  const openReview = async (p: Preview = preview(), url = REVIEW_URL) => {
    await go(url);
    await answerReview((req) => req.flush(p));
  };
  /** Answers the ticket's entry reads (nothing pending unless the test says so). */
  const answerTicket = async (pending: boolean) => {
    if (pending) http.expectOne(`${PREVIEWS}/pending`).flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();
  };
  return { harness, http, router, el, text, button, row, settle, go, answerReview, openReview, answerTicket };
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

const validUntil = (p: Preview) => new Date(p.expiresAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const failures: [string, (req: TestRequest) => void][] = [
  ['a server error', (req) => req.flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' })],
  ['a network failure', (req) => req.error(new ProgressEvent('error'))],
];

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

describe('ReviewPage — review by preview id (T-9)', () => {
  it('AC-5: shows every row of the preview, the exchange rate for another currency and "Valid until"', async () => {
    const { text, row, openReview } = await setup();
    await openReview(USD_LIMIT_PREVIEW);
    expect(row('Instrument')).toBe('Acme Corp (USD) (ACME)');
    expect(row('Side')).toBe('Buy');
    expect(row('Quantity')).toBe('3');
    expect(row('Order type')).toBe('Limit');
    expect(row('Limit price')).toBe('210.50 USD');
    expect(row('Estimated value')).toBe('580.98 EUR');
    expect(row('Fees')).toBe('4.95 EUR');
    expect(row('Estimated total')).toBe('585.93 EUR');
    expect(row('Exchange rate')).toBe('1 USD = 0.920000 EUR');
    expect(text()).toContain(`Valid until ${validUntil(USD_LIMIT_PREVIEW)}`);
  });

  it('AC-5: shows no exchange rate and no price row for a market order in the cash currency', async () => {
    const { row, openReview } = await setup();
    await openReview(preview());
    expect(row('Exchange rate')).toBeUndefined();
    expect(row('Limit price')).toBeUndefined();
    expect(row('Stop price')).toBeUndefined();
    expect(row('Estimated total')).toBe('130.90 EUR');
  });

  it('AC-5: a GBp instrument shows the rate of its major currency (GBP)', async () => {
    const { row, openReview } = await setup();
    await openReview(preview({ draft: { ...MARKET_DRAFT, symbol: 'BRIT' }, instrumentName: 'British Utilities', fxRate: 1.17 }));
    expect(row('Exchange rate')).toBe('1 GBP = 1.170000 EUR');
  });

  it('AC-7: with consent required: "Step 2 of 4: Review" and Continue; the documents step disables Confirm order until the KID is ticked; the request carries consentAccepted: true', async () => {
    const { http, router, el, text, button, settle, openReview, answerReview } = await setup();
    await openReview(CONSENT_PREVIEW);
    expect(text()).toContain('Step 2 of 4: Review');
    expect(button('Confirm order')).toBeUndefined();

    button('Continue')!.click();
    await settle();
    expect(router.url).toBe(`${REVIEW_URL}/documents`);
    await answerReview((req) => req.flush(CONSENT_PREVIEW));
    expect(text()).toContain('Step 3 of 4: Documents');
    expect(document.activeElement?.textContent).toBe('Step 3 of 4: Documents');
    expect(text()).toContain('Before you confirm, read the Key Information Document for this product.');
    const box = el.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.closest('label')?.textContent?.trim()).toBe('I have read the Key Information Document (KID) and accept it.');
    expect(button('Confirm order')!.disabled).toBe(true);

    box.click();
    await settle();
    expect(button('Confirm order')!.disabled).toBe(false);
    button('Confirm order')!.click();
    await settle();
    const place = http.expectOne(ORDERS);
    expect(place.request.body).toEqual({ previewId: PREVIEW_ID, consentAccepted: true });
    place.flush(ORDER_ACCEPTED);
    await settle();
    expect(text()).toContain('Step 4 of 4: Confirmation');
    expect(text()).toContain('Order placed');
  });

  it('AC-7: Back on the documents step returns to the review step', async () => {
    const { router, button, settle, go, answerReview } = await setup();
    await go(`${REVIEW_URL}/documents`);
    await answerReview((req) => req.flush(CONSENT_PREVIEW));
    button('Back')!.click();
    await settle();
    expect(router.url).toBe(REVIEW_URL);
    await answerReview((req) => req.flush(CONSENT_PREVIEW));
  });

  it('AC-8: without consent: "Step 2 of 3: Review", Confirm order on the review step, and no documents step even at its URL', async () => {
    const { text, button, el, openReview } = await setup();
    await openReview(preview());
    expect(text()).toContain('Step 2 of 3: Review');
    expect(button('Confirm order')).toBeDefined();
    expect(button('Continue')).toBeUndefined();
    TestBed.inject(HttpTestingController).verify();

    await openReview(preview(), `${REVIEW_URL}/documents`);
    expect(text()).toContain('Step 2 of 3: Review');
    expect(text()).not.toContain('Documents');
    expect(el.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('AC-13: on reload the review reads the same preview again (loading first), creates nothing new, and the KID box is unticked', async () => {
    const { el, settle, go, answerReview } = await setup();
    await go(`${REVIEW_URL}/documents`);
    await answerReview((req) => req.flush(CONSENT_PREVIEW));
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();

    // A reload builds the product again from the URL: a fresh TestBed is the closest a component test gets.
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    const again = await setup();
    await again.harness.navigateByUrl(`${REVIEW_URL}/documents`);
    expect(again.text()).toContain('Loading your order review…');
    again.http.expectNone({ method: 'POST', url: PREVIEWS });
    await again.answerReview((req) => req.flush(CONSENT_PREVIEW));
    expect(again.text()).toContain('Step 3 of 4: Documents');
    expect((again.el.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
    expect(again.button('Confirm order')!.disabled).toBe(true);
  });

  it('AC-17: an expired preview shows the expiry message and Back to ticket restores the draft the server returned', async () => {
    const { el, text, button, router, settle, go, answerReview, answerTicket } = await setup();
    await go(REVIEW_URL);
    await answerReview((req) => req.flush(problemExpired(LIMIT_USD_DRAFT), { status: 410, statusText: 'Gone' }));
    expect(text()).toContain(EXPIRED_TEXT);
    expect(el.querySelector('dl')).toBeNull();

    button('Back to ticket')!.click();
    await settle();
    expect(router.url).toBe('/');
    // Coming back from that review: no pending check, no prompt.
    await answerTicket(false);
    expectTicketShows(el, LIMIT_USD_DRAFT);
  });

  const notFound: [string, (req: TestRequest) => void][] = [
    ['unknown or someone else’s (404)', (req) => req.flush(PROBLEM_NOT_FOUND, { status: 404, statusText: 'Not Found' })],
    ['malformed (400)', (req) => req.flush(PROBLEM_MALFORMED, { status: 400, statusText: 'Bad Request' })],
  ];
  it.each(notFound)('AC-24: an id that is %s shows the same not-found message, Back to ticket and no order data', async (_name, answer) => {
    const { el, text, button, router, settle, go, answerReview, answerTicket } = await setup();
    await go(REVIEW_URL);
    await answerReview(answer);
    expect(text()).toContain(NOT_FOUND_TEXT);
    expect(el.querySelector('dl')).toBeNull();
    expect(text()).not.toMatch(/EUR|VWCE|Step/);

    button('Back to ticket')!.click();
    await settle();
    expect(router.url).toBe('/');
    // Nothing to restore: the ticket runs its pending check and starts empty.
    await answerTicket(true);
    expectTicketShows(el, MARKET_DRAFT);
  });

  it('AC-25: a preview already confirmed shows "This order has already been placed" with reference and status, and no Confirm order', async () => {
    const { text, button, go, answerReview } = await setup();
    await go(REVIEW_URL);
    await answerReview((req) => req.flush(problemAlreadyPlaced(ORDER_ID, 'executed'), { status: 409, statusText: 'Conflict' }));
    expect(text()).toContain('This order has already been placed');
    expect(text()).toContain(`Reference: ${ORDER_ID}`);
    expect(text()).toContain('Status: Executed');
    expect(button('Confirm order')).toBeUndefined();
  });

  it('AC-25: a preview already rejected at confirmation shows that rejection on reload', async () => {
    const { text, button, go, answerReview } = await setup();
    await go(REVIEW_URL);
    await answerReview((req) => req.flush(problemAlreadyRejected('price-changed'), { status: 409, statusText: 'Conflict' }));
    expect(text()).toContain('The bank did not accept your order');
    expect(text()).toContain(REASON_TEXT['price-changed']);
    expect(button('Confirm order')).toBeUndefined();
  });

  it.each(failures)('AC-28: when reading the preview fails (%s) it shows the load error with Try again, which reads it again', async (_name, fail) => {
    const { el, text, button, settle, go, answerReview } = await setup();
    await go(REVIEW_URL);
    expect(text()).toContain('Loading your order review…');
    await answerReview(fail);
    expect(text()).toContain("We couldn't load your order review.");
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('dl')).toBeNull();

    button('Try again')!.click();
    await settle();
    await answerReview((req) => req.flush(preview()), PREVIEW_ID, false);
    expect(text()).toContain('Step 2 of 3: Review');
  });

  it('AC-28 / BR-12: reading the preview gives up when the server does not answer in time', async () => {
    const { text, http, settle, go } = await setup(SHORT_TIMEOUT_MS);
    await go(REVIEW_URL);
    const read = http.expectOne(`${PREVIEWS}/${PREVIEW_ID}`);
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await waitPastTimeout();
    await settle();
    expect(read.cancelled).toBe(true);
    expect(text()).toContain("We couldn't load your order review.");
  });
});

describe('ReviewPage — confirmation (T-10)', () => {
  it('AC-11: Confirm order shows "Placing your order…", sends exactly one request with that preview id, then "Order placed" with reference and status', async () => {
    const { http, text, button, settle, openReview } = await setup();
    await openReview(preview());
    button('Confirm order')!.click();
    await settle();
    expect(text()).toContain('Placing your order…');
    const place = http.expectOne(ORDERS);
    expect(place.request.method).toBe('POST');
    expect(place.request.body).toEqual({ previewId: PREVIEW_ID, consentAccepted: false });
    place.flush(ORDER_ACCEPTED);
    await settle();
    expect(text()).toContain('Step 3 of 3: Confirmation');
    expect(text()).toContain('Order placed');
    expect(text()).toContain(`Reference: ${ORDER_ID}`);
    expect(text()).toContain('Status: Open');
    expect(document.activeElement?.textContent).toBe('Order placed');
    expect(button('Confirm order')).toBeUndefined();
  });

  it.each(failures)('AC-12: when confirming fails (%s) it shows the placing error; Try again sends the same preview id and shows "Order placed"', async (_name, fail) => {
    const { http, el, text, button, settle, openReview } = await setup();
    await openReview(preview());
    button('Confirm order')!.click();
    await settle();
    fail(http.expectOne(ORDERS));
    await settle();
    expect(text()).toContain(PLACE_ERROR_TEXT);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe(PLACE_ERROR_TEXT);
    // Only Try again: going back and reviewing again could place a second order.
    expect(button('Confirm order')).toBeUndefined();
    expect(button('Back to ticket')).toBeUndefined();

    button('Try again')!.click();
    await settle();
    const again = http.expectOne(ORDERS);
    expect(again.request.body).toEqual({ previewId: PREVIEW_ID, consentAccepted: false });
    again.flush(ORDER_ACCEPTED);
    await settle();
    expect(text()).toContain('Order placed');
  });

  it('AC-12: when the order was placed but the answer was lost, Try again shows "This order has already been placed" with that order', async () => {
    const { http, text, button, settle, openReview } = await setup();
    await openReview(preview());
    button('Confirm order')!.click();
    await settle();
    http.expectOne(ORDERS).flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' });
    await settle();
    button('Try again')!.click();
    await settle();
    http.expectOne(ORDERS).flush(problemAlreadyPlaced(ORDER_ID, 'open'), { status: 409, statusText: 'Conflict' });
    await settle();
    expect(text()).toContain('This order has already been placed');
    expect(text()).toContain(`Reference: ${ORDER_ID}`);
    expect(text()).toContain('Status: Open');
  });

  const confirmReasons: [string, RejectionReason][] = [
    ['AC-16', 'price-changed'],
    ['AC-16', 'insufficient-funds'],
    ['AC-20', 'market-closed'],
  ];
  it.each(confirmReasons)('%s: a confirm-time %s rejection shows its reason and Back to ticket fills the ticket with the draft, without a prompt', async (_ac, reason) => {
    const { http, el, text, button, router, settle, openReview, answerTicket } = await setup();
    await openReview(USD_LIMIT_PREVIEW);
    button('Confirm order')!.click();
    await settle();
    http.expectOne(ORDERS).flush(rejection(reason));
    await settle();
    expect(text()).toContain('The bank did not accept your order');
    expect(text()).toContain(REASON_TEXT[reason]);
    expect(text()).not.toContain('Order placed');

    button('Back to ticket')!.click();
    await settle();
    expect(router.url).toBe('/');
    await answerTicket(false);
    expectTicketShows(el, LIMIT_USD_DRAFT);
    expect(text()).not.toContain('You have an order waiting for confirmation');
  });

  it('AC-17: Confirm order on a review left open past expiry shows the expiry message; Back to ticket keeps the draft', async () => {
    const { http, el, text, button, settle, openReview, answerTicket } = await setup();
    await openReview(USD_LIMIT_PREVIEW);
    button('Confirm order')!.click();
    await settle();
    http.expectOne(ORDERS).flush(problemExpired(LIMIT_USD_DRAFT), { status: 410, statusText: 'Gone' });
    await settle();
    expect(text()).toContain(EXPIRED_TEXT);
    button('Back to ticket')!.click();
    await settle();
    await answerTicket(false);
    expectTicketShows(el, LIMIT_USD_DRAFT);
  });

  it('AC-19: a double click on Confirm order disables it, marks it busy and sends exactly one request', async () => {
    const { http, text, button, settle, openReview } = await setup();
    await openReview(preview());
    const confirm = button('Confirm order')!;
    confirm.click();
    confirm.click();
    await settle();
    expect(confirm.disabled).toBe(true);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    confirm.click();
    const place = http.expectOne(ORDERS); // fails if more than one was sent
    place.flush(ORDER_ACCEPTED);
    await settle();
    expect(text().match(/Reference:/g)).toHaveLength(1);
  });

  it('AC-21: with no answer within the timeout it shows the placing error; Try again sends the same id and shows the answer', async () => {
    const { http, text, button, settle, openReview } = await setup(SHORT_TIMEOUT_MS);
    await openReview(preview());
    button('Confirm order')!.click();
    await settle();
    const first = http.expectOne(ORDERS);
    await waitPastTimeout();
    await settle();
    expect(first.cancelled).toBe(true);
    expect(text()).toContain(PLACE_ERROR_TEXT);
    expect(document.activeElement?.textContent).toBe(PLACE_ERROR_TEXT);

    button('Try again')!.click();
    await settle();
    const again = http.expectOne(ORDERS);
    expect(again.request.body).toEqual({ previewId: PREVIEW_ID, consentAccepted: false });
    // The first request had placed it: the server replays that order.
    again.flush(problemAlreadyPlaced(ORDER_ID, 'open'), { status: 409, statusText: 'Conflict' });
    await settle();
    expect(text()).toContain('This order has already been placed');
    expect(text()).toContain(`Reference: ${ORDER_ID}`);
  });

  it('AC-22: confirming in a second tab after the first placed the order shows "This order has already been placed" with the same reference', async () => {
    const { http, text, button, settle, openReview } = await setup();
    await openReview(preview()); // this tab loaded the review before the other tab confirmed
    button('Confirm order')!.click();
    await settle();
    http.expectOne(ORDERS).flush(problemAlreadyPlaced(ORDER_ID, 'open'), { status: 409, statusText: 'Conflict' });
    await settle();
    expect(text()).toContain('This order has already been placed');
    expect(text()).toContain(`Reference: ${ORDER_ID}`);
    expect(text()).toContain('Status: Open');
    expect(button('Confirm order')).toBeUndefined();
  });
});

describe('ReviewPage — back to the ticket (BR-6 exception)', () => {
  it('AC-18: Back to ticket from the review shows that draft without a pending check or prompt', async () => {
    const { el, text, button, router, settle, openReview, answerTicket } = await setup();
    await openReview(USD_LIMIT_PREVIEW);
    button('Back to ticket')!.click();
    await settle();
    expect(router.url).toBe('/');
    await answerTicket(false);
    expectTicketShows(el, LIMIT_USD_DRAFT);
    expect(text()).not.toContain('You have an order waiting for confirmation');
  });

  it("AC-18: the browser's back button from the review shows that draft without a prompt", async () => {
    const { el, text, router, settle, go, answerReview, answerTicket } = await setup();
    router.setUpLocationChangeListener(); // what bootstrapping does in the app: follow the browser's history
    await go('/');
    await answerTicket(true);
    await go(REVIEW_URL);
    await answerReview((req) => req.flush(USD_LIMIT_PREVIEW));
    TestBed.inject(Location).back(); // the browser's back button
    await settle();
    expect(router.url).toBe('/');
    await answerTicket(false);
    expectTicketShows(el, LIMIT_USD_DRAFT);
    expect(text()).not.toContain('You have an order waiting for confirmation');
  });

  it('BR-6: opening the ticket after going elsewhere (not straight from the review) runs the pending check and shows the prompt', async () => {
    const { http, el, button, go, openReview, settle } = await setup();
    await openReview(USD_LIMIT_PREVIEW);
    await go('/elsewhere'); // e.g. another section of the finance shell
    expect(el.textContent).toContain('Elsewhere');
    await go('/');
    http.expectOne(`${PREVIEWS}/pending`).flush(USD_LIMIT_PREVIEW);
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();
    expect(button('Continue')).toBeDefined();
    expect(el.querySelector('form')).toBeNull();
  });

  const leaveAfterConfirm: [string, (ctx: Awaited<ReturnType<typeof setup>>) => Promise<void>][] = [
    ['while the confirmation is in flight', async () => undefined],
    [
      'after the confirmation failed',
      async ({ http, text, settle }) => {
        http.expectOne(ORDERS).flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' });
        await settle();
        expect(text()).toContain(PLACE_ERROR_TEXT);
      },
    ],
  ];
  it.each(leaveAfterConfirm)(
    "BR-2 / BR-6: the browser's back button %s keeps no draft: the ticket runs the pending check instead",
    async (_when, afterConfirm) => {
      const ctx = await setup();
      const { http, el, text, router, button, settle, go, answerReview, answerTicket } = ctx;
      router.setUpLocationChangeListener();
      await go('/');
      await answerTicket(true);
      await go(REVIEW_URL);
      await answerReview((req) => req.flush(USD_LIMIT_PREVIEW));
      button('Confirm order')!.click();
      await settle();
      await afterConfirm(ctx);

      TestBed.inject(Location).back(); // the browser's back button
      await settle();
      expect(router.url).toBe('/');
      // Leaving cancels a confirmation still in flight; the server may already have placed it.
      http.match(ORDERS).forEach((req) => expect(req.cancelled).toBe(true));
      expect(text()).toContain('Checking for an order in progress…');
      expect(el.querySelector('form')).toBeNull();

      // Not placed: the server still offers A, and the client chooses again.
      http.expectOne(`${PREVIEWS}/pending`).flush(USD_LIMIT_PREVIEW);
      http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
      http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
      http.expectOne('/api/finance/rates').flush(RATES);
      await settle();
      expect(text()).toContain('You have an order waiting for confirmation');
      expect(el.querySelector('form')).toBeNull();
    },
  );
});
