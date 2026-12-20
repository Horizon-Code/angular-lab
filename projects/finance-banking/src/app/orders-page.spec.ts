import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FinanceApi, FINANCE_REQUEST_TIMEOUT, financeRequestTimeout } from '@lab/finance-data-access';
import {
  CASH_ACCOUNT,
  INSTRUMENTS,
  OPEN_ORDER_ID,
  order,
  ORDER_ACCEPTED,
  ORDER_ID,
  ORDERS,
  preview,
  PREVIEW_ID,
  PROBLEM_SERVER_ERROR,
  problemAlreadyPlaced,
  RATES,
} from '../testing/finance-fixtures';
import { bankingFeatures, forgetBankingFeatures } from './features';
import { OrderFlow } from './order-flow';
import { orderRoutes } from './order.routes';

/**
 * Spec banking-orders T-15: the order list, its entry points and Refresh.
 * Every HTTP call is answered by the test through HttpTestingController
 * (AGENTS.md "Failure scenarios").
 */
const LIST = '/api/finance/orders';
const SHORT_TIMEOUT_MS = 200;
const waitPastTimeout = () => new Promise((resolve) => setTimeout(resolve, SHORT_TIMEOUT_MS + 50));

/** `d MMM y, HH:mm` in the browser's time zone (spec "States"). */
const pad = (n: number) => String(n).padStart(2, '0');
function shownDate(iso: string): string {
  const d = new Date(iso);
  const month = d.toLocaleString('en-US', { month: 'short' });
  return `${d.getDate()} ${month} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const LOADING = 'Loading your orders…';
const ERROR = "We couldn't load your orders.";
const EMPTY = 'You have no orders yet.';

async function setup(timeoutMs?: number) {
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
  const link = (name: string) => [...el.querySelectorAll('a')].find((a) => a.textContent?.trim() === name) as HTMLAnchorElement | undefined;
  const entries = () => [...el.querySelectorAll<HTMLAnchorElement>('ul a')];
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
  const answerList = async (answer: (req: TestRequest) => void) => {
    const req = http.expectOne(LIST);
    expect(req.request.method).toBe('GET');
    answer(req);
    await settle();
  };
  return { harness, http, router, el, text, button, link, entries, settle, go, answerList };
}

/** Other feature flags than the shipped ones (the test setup serves those to every test). */
function serveFeatures(flags: { ordersList: boolean }) {
  forgetBankingFeatures();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(flags)));
}

afterEach(() => {
  try {
    TestBed.inject(HttpTestingController).verify();
  } finally {
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    forgetBankingFeatures();
  }
});

const failures: [string, (req: TestRequest) => void][] = [
  ['a server error', (req) => req.flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' })],
  ['a network failure', (req) => req.error(new ProgressEvent('error'))],
];

describe('OrdersPage — the order list (T-15)', () => {
  it('AC-1: shows "Loading your orders…", then "Your orders" and one link per order in the server\'s order with every detail', async () => {
    const { text, entries, go, answerList } = await setup();
    await go('/orders');
    expect(text()).toContain('Your orders');
    expect(text()).toContain(LOADING);
    await answerList((req) => req.flush(ORDERS));
    expect(text()).not.toContain(LOADING);

    const links = entries();
    expect(links.map((a) => a.getAttribute('href'))).toEqual(ORDERS.map((o) => `/orders/${o.orderId}`));
    const first = (links[0].textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(first).toContain('Buy Global equity ETF (EUR) (VWCE)');
    expect(first).toContain('Limit · 0 of 10 executed');
    expect(first).toContain('Open');
    expect(first).toContain('Estimated total 1,214.82 EUR');
    expect(first).toContain(`Placed ${shownDate(ORDERS[0].createdAt)}`);
    // The link's accessible name (its text) contains the reference.
    expect(first).toContain(`Reference: ${OPEN_ORDER_ID}`);
  });

  it('AC-4 / BO-17: every status is shown as its text, with the executed count from the server', async () => {
    const { entries, go, answerList } = await setup();
    await go('/orders');
    await answerList((req) => req.flush(ORDERS));
    const texts = entries().map((a) => (a.textContent ?? '').replace(/\s+/g, ' '));
    expect(texts[0]).toContain('Open');
    expect(texts[1]).toContain('Partly executed');
    expect(texts[1]).toContain('Limit · 5 of 10 executed');
    expect(texts[2]).toContain('Executed');
    expect(texts[2]).toContain('Sell British Utilities (London, quoted in pence) (BRIT)');
    expect(texts[2]).toContain('Market · 4 of 4 executed');
    expect(texts[3]).toContain('Cancelled');
    expect(texts[3]).toContain('Stop · 0 of 3 executed');
  });

  it('AC-2 / BO-2: an empty list shows "You have no orders yet." and Buy or sell, and no error', async () => {
    const { text, link, entries, go, answerList } = await setup();
    await go('/orders');
    await answerList((req) => req.flush([]));
    expect(text()).toContain(EMPTY);
    expect(text()).not.toContain(ERROR);
    expect(entries()).toHaveLength(0);
    expect(link('Buy or sell')).toBeDefined();
  });

  it.each(failures)('AC-3 / BO-2: when loading fails (%s) it shows the error with Try again, never "no orders"; Try again shows the list', async (_name, fail) => {
    const { el, text, button, settle, go, answerList } = await setup();
    await go('/orders');
    await answerList(fail);
    expect(text()).toContain(ERROR);
    expect(text()).not.toContain(EMPTY);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe(ERROR);

    button('Try again')!.click();
    await settle();
    await answerList((req) => req.flush(ORDERS));
    expect(text()).not.toContain(ERROR);
    expect(el.querySelectorAll('ul a')).toHaveLength(ORDERS.length);
  });

  it('AC-3 / BO-12: a list with no answer within the timeout shows the error', async () => {
    const { http, text, settle, go } = await setup(SHORT_TIMEOUT_MS);
    await go('/orders');
    const req = http.expectOne(LIST);
    await waitPastTimeout();
    await settle();
    expect(req.cancelled).toBe(true);
    expect(text()).toContain(ERROR);
    expect(text()).not.toContain(EMPTY);
  });

  it('AC-6 / BO-1: the list does not change by itself; Refresh shows "Loading your orders…" and reads the server again', async () => {
    const { http, text, button, entries, settle, go, answerList } = await setup();
    await go('/orders');
    await answerList((req) => req.flush(ORDERS));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await settle();
    http.expectNone(LIST); // never polled

    const newer = order({ orderId: 'ORD-000043' });
    button('Refresh')!.click();
    await settle();
    expect(text()).toContain(LOADING);
    await answerList((req) => req.flush([newer, ...ORDERS]));
    expect(entries()[0].textContent).toContain('Reference: ORD-000043');
  });

  it('BO-1: entering the list again reads it again (nothing kept from an earlier visit)', async () => {
    const { go, answerList } = await setup();
    await go('/orders');
    await answerList((req) => req.flush(ORDERS));
    await go(`/orders/${OPEN_ORDER_ID}`);
    TestBed.inject(HttpTestingController).expectOne(`${LIST}/${OPEN_ORDER_ID}`).flush(ORDERS[0]);
    await go('/orders');
    await answerList((req) => req.flush([]));
  });

  it('AC-8 / AC-32: an entry is a link to the order detail', async () => {
    const { http, router, entries, settle, go, answerList } = await setup();
    await go('/orders');
    await answerList((req) => req.flush(ORDERS));
    entries()[1].click();
    await settle();
    expect(router.url).toBe(`/orders/${ORDERS[1].orderId}`);
    http.expectOne(`${LIST}/${ORDERS[1].orderId}`).flush(ORDERS[1]);
  });
});

describe('Entry points (T-15)', () => {
  it('AC-7: Buy or sell on the list opens the ticket; Your orders on the ticket opens the list', async () => {
    const { http, router, link, settle, go, answerList } = await setup();
    await go('/orders');
    await answerList((req) => req.flush([]));
    link('Buy or sell')!.click();
    await settle();
    expect(router.url).toBe('/');
    http.expectOne(`${LIST}/previews/pending`).flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();

    link('Your orders')!.click();
    await settle();
    expect(router.url).toBe('/orders');
    await answerList((req) => req.flush(ORDERS));
  });

  it('AC-7: the ticket shows Your orders in every state, also while loading and on error', async () => {
    const { http, link, settle, go } = await setup();
    await go('/');
    expect(link('Your orders')).toBeDefined();
    http.expectOne(`${LIST}/previews/pending`).flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' });
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();
    expect(link('Your orders')).toBeDefined();
  });

  it('AC-5 / BO-14: View your orders after "Order placed" reads the list from the server', async () => {
    const { http, router, text, link, button, settle, go, answerList } = await setup();
    await go(`/review/${PREVIEW_ID}`);
    http.expectOne(`${LIST}/previews/${PREVIEW_ID}`).flush(preview());
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await settle();
    button('Confirm order')!.click();
    await settle();
    http.expectOne(LIST).flush(ORDER_ACCEPTED);
    await settle();
    expect(text()).toContain('Order placed');

    link('View your orders')!.click();
    await settle();
    expect(router.url).toBe('/orders');
    await answerList((req) => req.flush([order({ orderId: ORDER_ID }), ...ORDERS]));
    expect(text()).toContain(`Reference: ${ORDER_ID}`);
  });

  it('AC-5: "This order has already been placed" also offers View your orders', async () => {
    const { http, router, link, settle, go, answerList } = await setup();
    await go(`/review/${PREVIEW_ID}/documents`);
    http.expectOne(`${LIST}/previews/${PREVIEW_ID}`).flush(problemAlreadyPlaced(), { status: 409, statusText: 'Conflict' });
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await settle();
    link('View your orders')!.click();
    await settle();
    expect(router.url).toBe('/orders');
    await answerList((req) => req.flush(ORDERS));
  });
});

describe('the ordersList feature flag (plan phase 9)', () => {
  it('off: the ticket shows no Your orders link once the flags are read', async () => {
    serveFeatures({ ordersList: false });
    const { http, link, settle, go } = await setup();
    await go('/');
    await bankingFeatures();
    await settle();
    http.expectOne(`${LIST}/previews/pending`).flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
    await settle();
    expect(link('Your orders')).toBeUndefined();
  });

  it('off: "Order placed" offers no View your orders', async () => {
    serveFeatures({ ordersList: false });
    const { http, text, link, button, settle, go } = await setup();
    await go(`/review/${PREVIEW_ID}`);
    http.expectOne(`${LIST}/previews/${PREVIEW_ID}`).flush(preview());
    http.expectOne('/api/finance/instruments').flush(INSTRUMENTS);
    await settle();
    button('Confirm order')!.click();
    await settle();
    http.expectOne(LIST).flush(ORDER_ACCEPTED);
    await settle();
    expect(text()).toContain('Order placed');
    expect(link('View your orders')).toBeUndefined();
  });

  it('off: the order URLs do not exist, and the list is never read', async () => {
    serveFeatures({ ordersList: false });
    const { harness } = await setup();
    await expect(harness.navigateByUrl('/orders')).rejects.toThrow(/Cannot match any routes/);
    await expect(harness.navigateByUrl(`/orders/${ORDER_ID}`)).rejects.toThrow(/Cannot match any routes/);
  });
});
