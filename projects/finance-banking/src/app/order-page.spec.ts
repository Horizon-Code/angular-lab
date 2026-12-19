import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FinanceApi, FINANCE_REQUEST_TIMEOUT, financeRequestTimeout, Order, RejectionReason } from '@lab/finance-data-access';
import {
  CANCELLED_ORDER,
  EXECUTED_ORDER,
  OPEN_LIMIT_ORDER,
  OPEN_ORDER_ID,
  order,
  ORDERS,
  PARTLY_EXECUTED_ORDER,
  PROBLEM_INVALID_AMENDMENT,
  PROBLEM_MALFORMED,
  PROBLEM_ORDER_NOT_FOUND,
  PROBLEM_SERVER_ERROR,
  problemAmendmentRejected,
  problemOrderChanged,
  problemOrderNotChangeable,
} from '../testing/finance-fixtures';
import { OrderFlow } from './order-flow';
import { orderRoutes } from './order.routes';
import { REASON_TEXT } from './order-texts';

/**
 * Spec banking-orders T-16 (detail), T-17 (modify) and T-18 (cancel). Every
 * HTTP call is answered by the test through HttpTestingController (AGENTS.md
 * "Failure scenarios"); 409s, 422s and executions come from the server's
 * answers, as they would from the real one.
 */
const ORDERS_URL = '/api/finance/orders';
const orderUrl = (id: string) => `${ORDERS_URL}/${id}`;
const cancelUrl = (id: string) => `${ORDERS_URL}/${id}/cancellation`;
const SHORT_TIMEOUT_MS = 200;
const waitPastTimeout = () => new Promise((resolve) => setTimeout(resolve, SHORT_TIMEOUT_MS + 50));

const T = {
  loading: 'Loading this order…',
  loadError: "We couldn't load this order.",
  notFound: "We couldn't find this order.",
  saving: 'Saving your change…',
  saveError: "We couldn't confirm whether your change was saved.",
  rejected: 'The bank did not accept this change',
  unchanged: 'Your order is unchanged.',
  invalid: "The bank couldn't process this change. Check the quantity and price.",
  cancelHeading: 'Cancel this order?',
  cancelling: 'Cancelling your order…',
  cancelError: "We couldn't confirm whether your order was cancelled.",
  modified: 'Your order has been modified.',
  cancelled: 'Your order has been cancelled.',
  changedElsewhere: 'This order changed since you last saw it. Check it and try again if you still want to.',
  notChangeable: "We couldn't make this change because the order is no longer open.",
  partlyHint: "The price of a partly executed order can't be changed.",
} as const;

const pad = (n: number) => String(n).padStart(2, '0');
/** `d MMM y, HH:mm` in the browser's time zone. */
function shownDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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
  router.setUpLocationChangeListener(); // what bootstrapping does in the app: follow the browser's history
  const el = harness.fixture.nativeElement as HTMLElement;
  document.body.appendChild(el);
  const text = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const button = (name: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
  const link = (name: string) => [...el.querySelectorAll('a')].find((a) => a.textContent?.trim() === name) as HTMLAnchorElement | undefined;
  const row = (label: string) =>
    [...el.querySelectorAll('dl div')].find((r) => r.querySelector('dt')?.textContent?.trim() === label)?.querySelector('dd')?.textContent?.trim();
  const field = (label: string) => {
    const l = [...el.querySelectorAll('label')].find((x) => x.textContent?.trim() === label);
    return l ? (el.querySelector(`#${l.htmlFor}`) as HTMLInputElement) : undefined;
  };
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
  const type = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const press = async (name: string) => {
    const b = button(name);
    if (!b) throw new Error(`No button "${name}" in: ${text()}`);
    b.click();
    await settle();
  };
  const focused = () => (document.activeElement?.textContent ?? '').trim();
  /** Opens `url` and answers the read of the order. */
  const open = async (o: Order = OPEN_LIMIT_ORDER, url = `/orders/${o.orderId}`) => {
    await go(url);
    http.expectOne(orderUrl(o.orderId)).flush(o);
    await settle();
  };
  /** Opens the modify form of `o` from its detail (Modify order). */
  const openForm = async (o: Order = OPEN_LIMIT_ORDER) => {
    await open(o);
    await press('Modify order');
  };
  const expectModify = () => {
    const req = http.expectOne(orderUrl(OPEN_ORDER_ID));
    expect(req.request.method).toBe('PATCH');
    return req;
  };
  const expectCancel = (id = OPEN_ORDER_ID) => {
    const req = http.expectOne(cancelUrl(id));
    expect(req.request.method).toBe('POST');
    return req;
  };
  return { harness, http, router, el, text, button, link, row, field, settle, go, type, press, focused, open, openForm, expectModify, expectCancel };
}

afterEach(() => {
  try {
    TestBed.inject(HttpTestingController).verify();
  } finally {
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
  }
});

const failures: [string, (req: TestRequest) => void][] = [
  ['a server error', (req) => req.flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' })],
  ['a network failure', (req) => req.error(new ProgressEvent('error'))],
];
const conflict = { status: 409, statusText: 'Conflict' };

describe('OrderPage — detail (T-16)', () => {
  it('AC-8: shows "Loading this order…", then every row of an open limit order, no note, Modify order and Cancel order', async () => {
    const { http, text, row, button, focused, go, settle } = await setup();
    await go(`/orders/${OPEN_ORDER_ID}`);
    expect(text()).toContain(T.loading);
    http.expectOne(orderUrl(OPEN_ORDER_ID)).flush(OPEN_LIMIT_ORDER);
    await settle();

    expect(text()).toContain(`Order ${OPEN_ORDER_ID}`);
    expect(focused()).toBe(`Order ${OPEN_ORDER_ID}`);
    expect(row('Status')).toBe('Open');
    expect(row('Instrument')).toBe('Global equity ETF (EUR) (VWCE)');
    expect(row('Side')).toBe('Buy');
    expect(row('Order type')).toBe('Limit');
    expect(row('Quantity')).toBe('10');
    expect(row('Executed')).toBe('0 of 10');
    expect(row('Remaining')).toBe('10');
    expect(row('Limit price')).toBe('120.50 EUR');
    expect(row('Average executed price')).toBeUndefined();
    expect(row('Estimated total')).toBe('1,214.82 EUR');
    expect(row('Fees charged')).toBe('0.00 EUR');
    expect(row('Placed')).toBe(shownDate(OPEN_LIMIT_ORDER.createdAt));
    expect(row('Last updated')).toBe(shownDate(OPEN_LIMIT_ORDER.updatedAt));
    expect(text()).not.toMatch(/Part of this order|fully executed|was cancelled/);
    expect(button('Modify order')).toBeDefined();
    expect(button('Cancel order')).toBeDefined();
  });

  it('AC-9: a partly executed order shows its status, executed count, average price in the trading currency, fees and note, and both actions', async () => {
    const { text, row, button, open } = await setup();
    await open(PARTLY_EXECUTED_ORDER);
    expect(row('Status')).toBe('Partly executed');
    expect(row('Executed')).toBe('5 of 10');
    expect(row('Remaining')).toBe('5');
    expect(row('Limit price')).toBe('215.00 USD');
    expect(row('Average executed price')).toBe('212.35 USD');
    expect(row('Fees charged')).toBe('4.95 EUR');
    expect(text()).toContain('Part of this order has executed. You can change or cancel only the remaining 5.');
    expect(button('Modify order')).toBeDefined();
    expect(button('Cancel order')).toBeDefined();
  });

  it('AC-10: an executed order shows its note and neither action; no Remaining row; a GBp price keeps its unit', async () => {
    const { text, row, button, open } = await setup();
    await open(EXECUTED_ORDER);
    expect(row('Status')).toBe('Executed');
    expect(row('Remaining')).toBeUndefined();
    expect(row('Limit price')).toBeUndefined();
    expect(row('Average executed price')).toBe('1,250.50 GBp');
    expect(text()).toContain('This order has been fully executed. It can no longer be modified or cancelled.');
    expect(button('Modify order')).toBeUndefined();
    expect(button('Cancel order')).toBeUndefined();
  });

  it('AC-10: cancelled orders show the note for nothing executed or for a partial execution, and neither action', async () => {
    const { text, row, button, open } = await setup();
    await open(CANCELLED_ORDER);
    expect(row('Status')).toBe('Cancelled');
    expect(row('Stop price')).toBe('140.00 EUR');
    expect(text()).toContain('This order was cancelled before anything executed.');
    expect(button('Modify order')).toBeUndefined();
    expect(button('Cancel order')).toBeUndefined();

    const partly = order({ orderId: 'ORD-000038', status: 'cancelled', changeable: false, executedQuantity: 5, remainingQuantity: 0 });
    await open(partly);
    expect(text()).toContain('This order was cancelled after 5 of 10 had executed. What executed stays executed.');
    expect(button('Cancel order')).toBeUndefined();
  });

  const notFound: [string, string, (req: TestRequest) => void][] = [
    ['unknown or someone else’s (404)', 'ORD-999999', (req) => req.flush(PROBLEM_ORDER_NOT_FOUND, { status: 404, statusText: 'Not Found' })],
    ['malformed (400)', 'not%20valid!', (req) => req.flush(PROBLEM_MALFORMED, { status: 400, statusText: 'Bad Request' })],
  ];
  it.each(notFound)('AC-11 / BO-13: a reference that is %s shows the same not-found view on the detail and the modify URL', async (_name, id, answer) => {
    for (const url of [`/orders/${id}`, `/orders/${id}/modify`]) {
      // Each URL is a new entry (a new page), as in the spec's case.
      TestBed.resetTestingModule();
      document.body.innerHTML = '';
      const { http, el, text, link, focused, go, settle } = await setup();
      await go(url);
      answer(http.expectOne((req) => req.url.startsWith(ORDERS_URL + '/') && req.method === 'GET'));
      await settle();
      // Only the message and the link: no order data, the same for every case.
      expect(text().replace(/\s+/g, '')).toBe(`${T.notFound}Back to your orders`.replace(/\s+/g, ''));
      expect(el.querySelector('dl')).toBeNull();
      expect(focused()).toBe(T.notFound);
      expect(link('Back to your orders')!.getAttribute('href')).toBe('/orders');
    }
  });

  it.each(failures)('AC-12: when loading the order fails (%s) it shows the error with Try again, which reads it again', async (_name, fail) => {
    const { http, el, text, focused, press, go, settle } = await setup();
    await go(`/orders/${OPEN_ORDER_ID}`);
    fail(http.expectOne(orderUrl(OPEN_ORDER_ID)));
    await settle();
    expect(text()).toContain(T.loadError);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector('dl')).toBeNull();
    expect(focused()).toBe(T.loadError);

    await press('Try again');
    http.expectOne(orderUrl(OPEN_ORDER_ID)).flush(OPEN_LIMIT_ORDER);
    await settle();
    expect(text()).toContain(`Order ${OPEN_ORDER_ID}`);
  });

  it('AC-12 / BO-12: reading the order gives up when the server does not answer in time', async () => {
    const { http, text, go, settle } = await setup(SHORT_TIMEOUT_MS);
    await go(`/orders/${OPEN_ORDER_ID}`);
    const req = http.expectOne(orderUrl(OPEN_ORDER_ID));
    await waitPastTimeout();
    await settle();
    expect(req.cancelled).toBe(true);
    expect(text()).toContain(T.loadError);
  });

  it('BO-1: Refresh reads the order again and shows the server\'s current version', async () => {
    const { http, row, text, press, open, settle } = await setup();
    await open();
    await press('Refresh');
    expect(text()).toContain(T.loading);
    http.expectOne(orderUrl(OPEN_ORDER_ID)).flush(PARTLY_EXECUTED_ORDER_AS_OPEN);
    await settle();
    expect(row('Status')).toBe('Partly executed');
  });

  it('Back to your orders opens the list', async () => {
    const { http, router, link, open, settle } = await setup();
    await open();
    link('Back to your orders')!.click();
    await settle();
    expect(router.url).toBe('/orders');
    http.expectOne(ORDERS_URL).flush(ORDERS);
  });

  it('AC-13: a reload of the modify form reads the order again and the form shows the server\'s values', async () => {
    const { field, type, openForm } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');

    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    const again = await setup();
    await again.go(`/orders/${OPEN_ORDER_ID}/modify`);
    expect(again.text()).toContain(T.loading);
    again.http.expectOne(orderUrl(OPEN_ORDER_ID)).flush(OPEN_LIMIT_ORDER);
    await again.settle();
    expect(again.text()).toContain(`Modify order ${OPEN_ORDER_ID}`);
    expect(again.field('Quantity')!.value).toBe('10');
  });

  it('AC-13: a reload with the cancel confirmation open shows the detail with the confirmation closed', async () => {
    const { press, open, text } = await setup();
    await open();
    await press('Cancel order');
    expect(text()).toContain(T.cancelHeading);

    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    const again = await setup();
    await again.open();
    expect(again.text()).not.toContain(T.cancelHeading);
    expect(again.button('Cancel order')).toBeDefined();
  });

  it("AC-13: after cancelling, the browser's back button to the detail reads it again: Cancelled, no actions", async () => {
    const { http, router, row, button, link, press, go, open, settle, expectCancel } = await setup();
    await go('/orders');
    http.expectOne(ORDERS_URL).flush(ORDERS);
    await open();
    await press('Cancel order');
    await press('Yes, cancel order');
    const cancelledOrder = order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 });
    expectCancel().flush(cancelledOrder);
    await settle();
    link('Back to your orders')!.click();
    await settle();
    http.expectOne(ORDERS_URL).flush([cancelledOrder]);
    await settle();

    TestBed.inject(Location).back();
    await settle();
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    http.expectOne(orderUrl(OPEN_ORDER_ID)).flush(cancelledOrder);
    await settle();
    expect(row('Status')).toBe('Cancelled');
    expect(button('Modify order')).toBeUndefined();
    expect(button('Cancel order')).toBeUndefined();
  });
});

/** The open limit order after the bank executed half of it (version moved). */
const PARTLY_EXECUTED_ORDER_AS_OPEN = order({
  status: 'partially-executed',
  executedQuantity: 5,
  remainingQuantity: 5,
  averageExecutedPrice: 120.5,
  feesCharged: { amount: 2.5, currency: 'EUR' },
  version: 1,
});

describe('OrderPage — modify (T-17)', () => {
  it('AC-14 / AC-33: Modify order opens the prefilled form with focus on its heading; saving sends one PATCH with the total, the new price and the version, then shows the returned order', async () => {
    const { router, text, row, field, type, press, focused, openForm, expectModify, settle } = await setup();
    const shown = order({ version: 3 });
    await openForm(shown);
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}/modify`);
    expect(focused()).toBe(`Modify order ${OPEN_ORDER_ID}`);
    expect(row('Instrument')).toBe('Global equity ETF (EUR) (VWCE)');
    expect(row('Side')).toBe('Buy');
    expect(row('Order type')).toBe('Limit');
    expect(row('Executed')).toBeUndefined();
    expect(field('Quantity')!.value).toBe('10');
    expect(field('Limit price')!.value).toBe('120.5');

    await type(field('Quantity')!, '12');
    await type(field('Limit price')!, '119.5');
    await press('Save change');
    expect(text()).toContain(T.saving);
    const save = button(text, 'Save change');
    expect(save.disabled).toBe(true);
    const req = expectModify();
    expect(req.request.body).toEqual({ quantity: 12, price: 119.5, expectedVersion: 3 });
    req.flush(order({ quantity: 12, remainingQuantity: 12, price: 119.5, estimatedTotal: { amount: 1437.39, currency: 'EUR' }, version: 4 }));
    await settle();

    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    expect(text()).toContain(T.modified);
    expect(focused()).toBe(T.modified);
    expect(row('Quantity')).toBe('12');
    expect(row('Limit price')).toBe('119.50 EUR');
    expect(row('Estimated total')).toBe('1,437.39 EUR');
  });

  it('AC-15 / BO-4: changing only the quantity sends no price and the price stays', async () => {
    const { row, field, type, press, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '7');
    await press('Save change');
    const req = expectModify();
    expect(req.request.body).toEqual({ quantity: 7, expectedVersion: 0 });
    req.flush(order({ quantity: 7, remainingQuantity: 7, version: 1 }));
    await settle();
    expect(row('Limit price')).toBe('120.50 EUR');
  });

  it('AC-16 / BO-4: a partly executed order edits the remaining quantity only; the request carries executed + remaining and no price', async () => {
    const { text, row, field, press, type, openForm, settle, http } = await setup();
    await openForm(PARTLY_EXECUTED_ORDER);
    expect(row('Executed')).toBe('5 of 10');
    expect(field('Quantity')).toBeUndefined();
    expect(field('Remaining quantity')!.value).toBe('5');
    expect(row('Limit price')).toBe('215.00 USD');
    expect(text()).toContain(T.partlyHint);
    expect(field('Limit price')).toBeUndefined();

    await type(field('Remaining quantity')!, '3');
    await press('Save change');
    const req = http.expectOne(orderUrl(PARTLY_EXECUTED_ORDER.orderId));
    expect(req.request.body).toEqual({ quantity: 8, expectedVersion: 1 });
    req.flush({ ...PARTLY_EXECUTED_ORDER, quantity: 8, remainingQuantity: 3, version: 2 });
    await settle();
    expect(row('Quantity')).toBe('8');
  });

  it('AC-17: an open market order shows only Quantity; saving sends no price', async () => {
    const { row, field, type, press, openForm, settle, expectModify } = await setup();
    const market = order({ type: 'market', price: undefined, quantity: 2, remainingQuantity: 2 });
    await openForm(market);
    expect(field('Limit price')).toBeUndefined();
    expect(field('Stop price')).toBeUndefined();
    expect(row('Limit price')).toBeUndefined();
    await type(field('Quantity')!, '4');
    await press('Save change');
    const req = expectModify();
    expect(req.request.body).toEqual({ quantity: 4, expectedVersion: 0 });
    req.flush({ ...market, quantity: 4, remainingQuantity: 4, version: 1 });
    await settle();
    expect(row('Quantity')).toBe('4');
  });

  it('a stop order labels its price field "Stop price"', async () => {
    const { field, openForm } = await setup();
    await openForm(order({ type: 'stop', price: 140 }));
    expect(field('Stop price')!.value).toBe('140');
  });

  const blocked: [string, string, string, string, string][] = [
    ['quantity 0', '0', '120.5', 'Enter a quantity greater than zero.', 'Quantity'],
    ['quantity 2.5', '2.5', '120.5', 'Quantity must be a whole number of shares.', 'Quantity'],
    ['an empty quantity', '', '120.5', 'Enter a quantity greater than zero.', 'Quantity'],
    ['an empty price', '10', '', 'Enter a price for this order type.', 'Limit price'],
    ['a price of 0', '10', '0', 'The price must be greater than zero.', 'Limit price'],
  ];
  it.each(blocked)('AC-18 / AC-33: Save change with %s shows the message next to the field, focuses the field and sends nothing', async (_case, qty, price, message, label) => {
    const { el, http, text, field, type, press, openForm } = await setup();
    await openForm();
    await type(field('Quantity')!, qty);
    await type(field('Limit price')!, price);
    await press('Save change');
    expect(text()).toContain(message);
    const input = field(label)!;
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    // The message is tied to its field, so it is announced when focus lands there.
    const described = input.getAttribute('aria-describedby')!.split(' ')[0];
    expect(el.querySelector(`#${described}`)?.textContent?.trim()).toBe(message);
    http.expectNone(orderUrl(OPEN_ORDER_ID));
  });

  it('AC-18: Save change with nothing changed says so next to Save change, focuses the message and sends nothing', async () => {
    const { http, text, press, focused, openForm } = await setup();
    await openForm();
    await press('Save change');
    expect(text()).toContain("You haven't changed anything yet.");
    expect(focused()).toBe("You haven't changed anything yet.");
    await press('Save change');
    expect(focused()).toBe("You haven't changed anything yet.");
    http.expectNone(orderUrl(OPEN_ORDER_ID));
  });

  it('AC-19: a 400 shows "The bank couldn\'t process this change…" on the form with the entries kept', async () => {
    const { text, field, type, press, focused, openForm, expectModify, settle, router } = await setup();
    await openForm();
    await type(field('Quantity')!, '11');
    await press('Save change');
    expectModify().flush(PROBLEM_INVALID_AMENDMENT, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}/modify`);
    expect(text()).toContain(T.invalid);
    expect(focused()).toBe(T.invalid);
    expect(field('Quantity')!.value).toBe('11');
  });

  const reasons: RejectionReason[] = ['insufficient-funds', 'market-closed', 'invalid-price', 'position-exceeded'];
  it.each(reasons)('AC-20 / AC-33 / BO-8: a 422 %s shows the refusal and its reason with the entries kept; Save change again modifies it', async (reason) => {
    const { text, row, field, type, press, focused, openForm, expectModify, settle } = await setup();
    await openForm(order({ version: 2 }));
    await type(field('Quantity')!, '30');
    await type(field('Limit price')!, '121');
    await press('Save change');
    expectModify().flush(problemAmendmentRejected(reason, order({ version: 2 })), { status: 422, statusText: 'Unprocessable Content' });
    await settle();
    expect(text()).toContain(T.rejected);
    expect(text()).toContain(REASON_TEXT[reason]);
    expect(text()).toContain(T.unchanged);
    expect(focused()).toBe(T.rejected);
    expect(field('Quantity')!.value).toBe('30');
    expect(field('Limit price')!.value).toBe('121');

    await press('Save change');
    const again = expectModify();
    expect(again.request.body).toEqual({ quantity: 30, price: 121, expectedVersion: 2 });
    again.flush(order({ quantity: 30, remainingQuantity: 30, price: 121, version: 3 }));
    await settle();
    expect(text()).toContain(T.modified);
    expect(row('Quantity')).toBe('30');
  });

  it('BO-6: a 422 carrying a newer order keeps the entries and the next save uses its version', async () => {
    const { field, type, press, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Save change');
    expectModify().flush(problemAmendmentRejected('market-closed', order({ version: 5 })), { status: 422, statusText: 'Unprocessable Content' });
    await settle();
    expect(field('Quantity')!.value).toBe('12');
    await press('Save change');
    const again = expectModify();
    expect(again.request.body).toEqual({ quantity: 12, expectedVersion: 5 });
    again.flush(order({ quantity: 12, version: 6 }));
    await settle();
  });

  it('AC-21 / BO-6 / BO-7: a stale save shows the changed-elsewhere message with the server\'s order, closes the form, and a new Modify order starts from it', async () => {
    const { router, text, row, field, type, press, focused, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Save change');
    const fromTabB = order({ quantity: 15, remainingQuantity: 15, version: 1 });
    expectModify().flush(problemOrderChanged(fromTabB), conflict);
    await settle();
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    expect(text()).toContain(T.changedElsewhere);
    expect(focused()).toBe(T.changedElsewhere);
    expect(row('Quantity')).toBe('15');

    await press('Modify order');
    expect(field('Quantity')!.value).toBe('15');
    expect(text()).not.toContain(T.changedElsewhere);
    await type(field('Quantity')!, '16');
    await press('Save change');
    const again = expectModify();
    expect(again.request.body).toEqual({ quantity: 16, expectedVersion: 1 });
    again.flush(order({ quantity: 16, version: 2 }));
    await settle();
    expect(text()).toContain(T.modified);
  });

  it('AC-22: the bank executed in between: changed-elsewhere with the partly executed order; nothing modified', async () => {
    const { text, row, field, type, press, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Save change');
    expectModify().flush(problemOrderChanged(PARTLY_EXECUTED_ORDER_AS_OPEN), conflict);
    await settle();
    expect(text()).toContain(T.changedElsewhere);
    expect(row('Status')).toBe('Partly executed');
    expect(row('Executed')).toBe('5 of 10');
    expect(row('Quantity')).toBe('10');
  });

  it('AC-23: no longer changeable: the message, Status Cancelled with its note, and no actions', async () => {
    const { text, row, button, field, type, press, focused, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Save change');
    expectModify().flush(problemOrderNotChangeable(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 })), conflict);
    await settle();
    expect(text()).toContain(T.notChangeable);
    expect(focused()).toBe(T.notChangeable);
    expect(row('Status')).toBe('Cancelled');
    expect(text()).toContain('This order was cancelled before anything executed.');
    expect(button('Modify order')).toBeUndefined();
    expect(button('Cancel order')).toBeUndefined();
  });

  it.each(failures)('AC-24 / BO-11: when saving fails (%s) it shows the error; Try again resends the same request and shows the result', async (_name, fail) => {
    const { el, text, field, type, press, focused, openForm, expectModify, settle } = await setup();
    await openForm(order({ version: 7 }));
    await type(field('Quantity')!, '12');
    await type(field('Limit price')!, '119');
    await press('Save change');
    fail(expectModify());
    await settle();
    expect(text()).toContain(T.saveError);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(focused()).toBe(T.saveError);
    expect(button(text, 'Save change', false)).toBeUndefined();

    await press('Try again');
    const again = expectModify();
    expect(again.request.body).toEqual({ quantity: 12, price: 119, expectedVersion: 7 });
    again.flush(order({ quantity: 12, price: 119, version: 8 }));
    await settle();
    expect(text()).toContain(T.modified);
  });

  it('AC-24 / BO-12: a save with no answer within the timeout shows the error; Try again after it was applied gets the changed-elsewhere answer', async () => {
    const { text, field, type, press, openForm, expectModify, settle } = await setup(SHORT_TIMEOUT_MS);
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Save change');
    const first = expectModify();
    await waitPastTimeout();
    await settle();
    expect(first.cancelled).toBe(true);
    expect(text()).toContain(T.saveError);
    await press('Try again');
    expectModify().flush(problemOrderChanged(order({ quantity: 12, version: 1 })), conflict);
    await settle();
    expect(text()).toContain(T.changedElsewhere);
  });

  it('AC-25 / BO-11: a double click on Save change disables it, marks it busy and sends exactly one PATCH', async () => {
    const { el, text, field, type, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    const save = button(text, 'Save change');
    const form = el.querySelector('form')!;
    form.requestSubmit(save);
    form.requestSubmit(save);
    await settle();
    expect(save.disabled).toBe(true);
    expect(save.getAttribute('aria-busy')).toBe('true');
    const req = expectModify(); // fails if more than one was sent
    req.flush(order({ quantity: 12, version: 1 }));
    await settle();
  });

  it('AC-33 / BO-16: Back to order returns to the detail with focus on its heading, without saving or reading again', async () => {
    const { http, router, focused, field, type, press, openForm } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Back to order');
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    expect(focused()).toBe(`Order ${OPEN_ORDER_ID}`);
    http.expectNone(orderUrl(OPEN_ORDER_ID));
  });

  const lateAnswers: [string, (req: TestRequest) => void, string, string][] = [
    ['200', (req) => req.flush(order({ quantity: 12, remainingQuantity: 12, version: 1 })), T.modified, '12'],
    ['409 order-changed', (req) => req.flush(problemOrderChanged(order({ quantity: 15, remainingQuantity: 15, version: 1 })), conflict), T.changedElsewhere, '15'],
    [
      '409 order-not-changeable',
      (req) => req.flush(problemOrderNotChangeable(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 })), conflict),
      T.notChangeable,
      '10',
    ],
  ];
  it.each(lateAnswers)(
    "the browser's back button during a save, then a %s: stays on the order's detail and shows the answer with focus on its message",
    async (_answer, answer, message, quantity) => {
      const { router, text, row, field, type, press, focused, openForm, expectModify, settle } = await setup();
      await openForm();
      await type(field('Quantity')!, '12');
      await press('Save change');
      const req = expectModify();
      TestBed.inject(Location).back(); // the browser's back button, before the answer
      await settle();
      expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);

      answer(req);
      await settle();
      expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
      expect(text()).toContain(message);
      expect(focused()).toBe(message);
      expect(row('Quantity')).toBe(quantity);
    },
  );

  it('AC-24: after a failed save, Back to order returns to the detail without sending anything', async () => {
    const { http, router, focused, field, type, press, openForm, expectModify, settle } = await setup();
    await openForm();
    await type(field('Quantity')!, '12');
    await press('Save change');
    expectModify().flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(button(() => '', 'Try again')).toBeDefined();
    await press('Back to order');
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    expect(focused()).toBe(`Order ${OPEN_ORDER_ID}`);
    http.expectNone(orderUrl(OPEN_ORDER_ID));
  });

  it('BO-4: the remaining quantity is prefilled from the server\'s remainingQuantity', async () => {
    const { field, openForm } = await setup();
    await openForm({ ...PARTLY_EXECUTED_ORDER, remainingQuantity: 4 });
    expect(field('Remaining quantity')!.value).toBe('4');
  });

  it('AC-13: Back to order from a deep-linked form shows the detail in its place', async () => {
    const { http, router, focused, press, open } = await setup();
    await open(OPEN_LIMIT_ORDER, `/orders/${OPEN_ORDER_ID}/modify`);
    await press('Back to order');
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    expect(focused()).toBe(`Order ${OPEN_ORDER_ID}`);
    http.expectNone(orderUrl(OPEN_ORDER_ID));
  });

  it("the browser's back button from the form shows the detail again", async () => {
    const { router, text, openForm, settle } = await setup();
    await openForm();
    TestBed.inject(Location).back();
    await settle();
    expect(router.url).toBe(`/orders/${OPEN_ORDER_ID}`);
    expect(text()).toContain(`Order ${OPEN_ORDER_ID}`);
    expect(text()).not.toContain('Modify order ORD');
  });

  it('BO-3: the modify URL of an order that is not changeable shows the detail with its note, not the form', async () => {
    const { text, field, open } = await setup();
    await open(EXECUTED_ORDER, `/orders/${EXECUTED_ORDER.orderId}/modify`);
    expect(text()).toContain(`Order ${EXECUTED_ORDER.orderId}`);
    expect(text()).toContain('This order has been fully executed. It can no longer be modified or cancelled.');
    expect(field('Quantity')).toBeUndefined();
  });

  it('BO-3: the actions follow the server\'s flag, not the status', async () => {
    const { button, open } = await setup();
    await open(order({ changeable: false }));
    expect(button('Modify order')).toBeUndefined();
    expect(button('Cancel order')).toBeUndefined();
  });
});

describe('OrderPage — cancel (T-18)', () => {
  it('AC-26 / AC-32: Cancel order opens the confirmation with focus on it; Keep order sends nothing and returns focus; Yes, cancel order sends one cancellation with the version', async () => {
    const { http, text, row, button: btn, press, focused, open, expectCancel, settle } = await setup();
    await open(order({ version: 4 }));
    await press('Cancel order');
    expect(text()).toContain(T.cancelHeading);
    expect(focused()).toBe(T.cancelHeading);
    expect(text()).toContain('Buy 10 Global equity ETF (EUR). Nothing has executed yet, so the whole order will be cancelled.');
    expect(btn('Yes, cancel order')).toBeDefined();

    await press('Keep order');
    expect(text()).not.toContain(T.cancelHeading);
    expect(focused()).toBe('Cancel order');
    http.expectNone(cancelUrl(OPEN_ORDER_ID));

    await press('Cancel order');
    await press('Yes, cancel order');
    expect(text()).toContain(T.cancelling);
    const req = expectCancel();
    expect(req.request.body).toEqual({ expectedVersion: 4 });
    req.flush(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 5 }));
    await settle();
    expect(text()).toContain(T.cancelled);
    expect(focused()).toBe(T.cancelled);
    expect(row('Status')).toBe('Cancelled');
    expect(text()).toContain('This order was cancelled before anything executed.');
    expect(btn('Modify order')).toBeUndefined();
    expect(btn('Cancel order')).toBeUndefined();
  });

  it('AC-27 / BO-10: a partly executed order\'s confirmation says what stays executed; after cancelling, the executed part is kept', async () => {
    const { text, row, press, open, expectCancel, settle } = await setup();
    await open(PARTLY_EXECUTED_ORDER);
    await press('Cancel order');
    expect(text()).toContain('Buy Acme Corp (USD). 5 of 10 have already executed and stay executed. The remaining 5 will be cancelled.');
    await press('Yes, cancel order');
    expectCancel(PARTLY_EXECUTED_ORDER.orderId).flush({ ...PARTLY_EXECUTED_ORDER, status: 'cancelled', changeable: false, remainingQuantity: 0, version: 2 });
    await settle();
    expect(row('Status')).toBe('Cancelled');
    expect(row('Executed')).toBe('5 of 10');
    expect(text()).toContain('This order was cancelled after 5 of 10 had executed. What executed stays executed.');
  });

  it('AC-28: a stale cancellation shows changed-elsewhere with the other tab\'s values; the order is still open with Cancel order', async () => {
    const { text, row, button: btn, press, focused, open, expectCancel, settle } = await setup();
    await open();
    await press('Cancel order');
    await press('Yes, cancel order');
    expectCancel().flush(problemOrderChanged(order({ quantity: 15, remainingQuantity: 15, version: 1 })), conflict);
    await settle();
    expect(text()).toContain(T.changedElsewhere);
    expect(focused()).toBe(T.changedElsewhere);
    expect(text()).not.toContain(T.cancelHeading);
    expect(row('Status')).toBe('Open');
    expect(row('Quantity')).toBe('15');
    expect(btn('Cancel order')).toBeDefined();
  });

  it('AC-28: cancelled in the other tab: not-changeable message with Status Cancelled', async () => {
    const { text, row, press, open, expectCancel, settle } = await setup();
    await open();
    await press('Cancel order');
    await press('Yes, cancel order');
    expectCancel().flush(problemOrderNotChangeable(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 })), conflict);
    await settle();
    expect(text()).toContain(T.notChangeable);
    expect(row('Status')).toBe('Cancelled');
  });

  it.each(failures)('AC-29 / BO-11: when cancelling fails (%s) it shows the error; Try again sends the same version and shows the result', async (_name, fail) => {
    const { el, text, press, focused, open, expectCancel, settle } = await setup();
    await open(order({ version: 6 }));
    await press('Cancel order');
    await press('Yes, cancel order');
    fail(expectCancel());
    await settle();
    expect(text()).toContain(T.cancelError);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(focused()).toBe(T.cancelError);
    await press('Try again');
    const again = expectCancel();
    expect(again.request.body).toEqual({ expectedVersion: 6 });
    again.flush(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 7 }));
    await settle();
    expect(text()).toContain(T.cancelled);
  });

  it('AC-29: when the cancellation was applied but its answer lost, Try again shows not-changeable with Status Cancelled', async () => {
    const { text, row, press, open, expectCancel, settle } = await setup();
    await open();
    await press('Cancel order');
    await press('Yes, cancel order');
    expectCancel().flush(PROBLEM_SERVER_ERROR, { status: 500, statusText: 'Server Error' });
    await settle();
    await press('Try again');
    expectCancel().flush(problemOrderNotChangeable(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 })), conflict);
    await settle();
    expect(text()).toContain(T.notChangeable);
    expect(row('Status')).toBe('Cancelled');
    expect(row('Executed')).toBe('0 of 10');
  });

  it('AC-30 / BO-12: with no answer within the timeout it shows the error; Try again cancels the order', async () => {
    const { text, press, open, expectCancel, settle } = await setup(SHORT_TIMEOUT_MS);
    await open();
    await press('Cancel order');
    await press('Yes, cancel order');
    const first = expectCancel();
    await waitPastTimeout();
    await settle();
    expect(first.cancelled).toBe(true);
    expect(text()).toContain(T.cancelError);
    await press('Try again');
    expectCancel().flush(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 }));
    await settle();
    expect(text()).toContain(T.cancelled);
  });

  it('AC-31 / BO-11: a double click on Yes, cancel order disables it, marks it busy and sends exactly one cancellation', async () => {
    const { button: btn, press, open, expectCancel, settle } = await setup();
    await open();
    await press('Cancel order');
    const yes = btn('Yes, cancel order')!;
    yes.click();
    yes.click();
    await settle();
    expect(yes.disabled).toBe(true);
    expect(yes.getAttribute('aria-busy')).toBe('true');
    yes.click();
    expectCancel().flush(order({ status: 'cancelled', changeable: false, remainingQuantity: 0, version: 1 }));
    await settle();
  });

  it('BO-13: a 404 to a cancellation shows the not-found view', async () => {
    const { text, el, press, open, expectCancel, settle } = await setup();
    await open();
    await press('Cancel order');
    await press('Yes, cancel order');
    expectCancel().flush(PROBLEM_ORDER_NOT_FOUND, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(text()).toContain(T.notFound);
    expect(el.querySelector('dl')).toBeNull();
  });
});

/** A button by its text, failing loudly when `required` and missing. */
function button(text: () => string, name: string, required?: true): HTMLButtonElement;
function button(text: () => string, name: string, required: false): HTMLButtonElement | undefined;
function button(text: () => string, name: string, required = true): HTMLButtonElement | undefined {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
  if (!found && required) throw new Error(`No button "${name}" in: ${text()}`);
  return found;
}
