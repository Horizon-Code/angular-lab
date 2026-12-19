import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { catchError, map, type Observable, of } from 'rxjs';
import {
  CashAccount,
  FINANCE_API,
  Instrument,
  Order,
  OrderCancellation,
  OrderDraftRequest,
  OrderModification,
  PlaceOrderResponse,
  Preview,
  PreviewResponse,
  RateTable,
} from './contract';
import {
  Confirmation,
  confirmationProblem,
  confirmed,
  Discard,
  discardProblem,
  PreviewCreation,
  previewCreated,
  previewCreationFailed,
  previewProblem,
  PreviewRead,
} from './preview-outcomes';
import { cancellationProblem, modificationProblem, OrderCancellationOutcome, OrderChange, OrderRead, orderReadProblem } from './order-outcomes';

const PREVIEWS = `${FINANCE_API}/orders/previews`;

const statusOf = (error: unknown): number => (error instanceof HttpErrorResponse ? error.status : 0);
const bodyOf = (error: unknown): unknown => (error instanceof HttpErrorResponse ? error.error : undefined);
const previewUrl = (previewId: string) => `${PREVIEWS}/${encodeURIComponent(previewId)}`;
const ORDERS = `${FINANCE_API}/orders`;
const orderUrl = (orderId: string) => `${ORDERS}/${encodeURIComponent(orderId)}`;

/**
 * Commands against the finance API. Reads are exposed as resources (see
 * `injectTicketData`, `injectPendingPreview`, `injectPreview`). Every command
 * answers with an outcome the UI switches on; it never throws.
 *
 * Product-scoped, NOT `providedIn: 'root'`: provide it next to the product's
 * `provideHttpClient(...)` (banking: remote.routes.ts). In the federated app the
 * root injector belongs to the shell, whose HttpClient has none of the product's
 * interceptors (scenario header, 15 s timeout).
 */
@Injectable()
export class FinanceApi {
  private readonly http = inject(HttpClient);

  /** BR-1: the server validates, prices and stores the draft, and answers with an opaque preview id. */
  createPreview(draft: OrderDraftRequest): Observable<PreviewCreation> {
    return this.http.post<PreviewResponse>(PREVIEWS, draft).pipe(
      map(previewCreated),
      catchError(() => of(previewCreationFailed())),
    );
  }

  /** BR-6: deletes the client's pending preview. */
  discardPreview(previewId: string): Observable<Discard> {
    return this.http.delete<void>(previewUrl(previewId)).pipe(
      map((): Discard => ({ kind: 'discarded' })),
      catchError((error: unknown) => of(discardProblem(statusOf(error)))),
    );
  }

  /**
   * BR-2: confirms a preview by id. Safe to repeat with the same id: the server
   * places at most one order and answers later attempts with 409 and the first
   * decision. `draft` is the reviewed draft, kept for a confirm-time rejection.
   */
  confirm(previewId: string, consentAccepted: boolean, draft: OrderDraftRequest): Observable<Confirmation> {
    return this.http.post<PlaceOrderResponse>(`${FINANCE_API}/orders`, { previewId, consentAccepted }).pipe(
      map((response) => confirmed(response, draft)),
      catchError((error: unknown) => of(confirmationProblem(statusOf(error), bodyOf(error), draft))),
    );
  }

  /**
   * BO-4, BO-6: modifies a placed order. `request` carries the new total, the
   * price only when it changes, and the version on screen. Safe to resend
   * unchanged (BO-11): if the first request was applied, the version moved and
   * the server answers 409 with the order as it is now.
   */
  modifyOrder(orderId: string, request: OrderModification): Observable<OrderChange> {
    return this.http.patch<Order>(orderUrl(orderId), request).pipe(
      map((order): OrderChange => ({ kind: 'changed', order })),
      catchError((error: unknown) => of(modificationProblem(statusOf(error), bodyOf(error)))),
    );
  }

  /** BO-9 – BO-11: cancels what is left of a placed order, at the version on screen. Safe to resend unchanged. */
  cancelOrder(orderId: string, request: OrderCancellation): Observable<OrderCancellationOutcome> {
    return this.http.post<Order>(`${orderUrl(orderId)}/cancellation`, request).pipe(
      map((order): OrderCancellationOutcome => ({ kind: 'changed', order })),
      catchError((error: unknown) => of(cancellationProblem(statusOf(error), bodyOf(error)))),
    );
  }
}

export interface TicketData {
  readonly instruments: readonly Instrument[];
  readonly cashAccount: CashAccount;
  readonly rates: RateTable;
}

/** One state for the three reads the ticket needs (loading, error, empty, data). */
export type TicketDataState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'empty' }
  | { readonly status: 'ready'; readonly data: TicketData };

/**
 * Loads instruments, the cash account and rates. Must run in an injection
 * context. Any failed read makes the whole view an error (never an empty
 * ticket); `reload()` retries the reads.
 */
export function injectTicketData() {
  const instruments = httpResource<Instrument[]>(() => `${FINANCE_API}/instruments`);
  const cashAccount = httpResource<CashAccount>(() => `${FINANCE_API}/cash-account`);
  const rates = httpResource<RateTable>(() => `${FINANCE_API}/rates`);
  const all = [instruments, cashAccount, rates];

  const state = computed<TicketDataState>(() => {
    if (all.some((r) => r.status() === 'error')) return { status: 'error' };
    if (!instruments.hasValue() || !cashAccount.hasValue() || !rates.hasValue()) return { status: 'loading' };
    if (instruments.value().length === 0) return { status: 'empty' };
    return { status: 'ready', data: { instruments: instruments.value(), cashAccount: cashAccount.value(), rates: rates.value() } };
  });

  return {
    state,
    reload: () => all.forEach((r) => r.reload()),
  };
}

/** The pending check (BR-6): loading, error, nothing pending (204), or the client's pending preview. */
export type PendingPreviewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'none' }
  | { readonly status: 'pending'; readonly preview: Preview };

/**
 * Asks the server whether the client has a pending preview. Must run in an
 * injection context. `enabled() === false` skips the request (state stays
 * `none`). Never cached: every ticket entry asks again.
 */
export function injectPendingPreview(enabled: () => boolean = () => true) {
  const pending = httpResource<Preview | null>(() => (enabled() ? `${PREVIEWS}/pending` : undefined));

  const state = computed<PendingPreviewState>(() => {
    if (!enabled()) return { status: 'none' };
    if (pending.status() === 'error') return { status: 'error' };
    if (pending.isLoading() || !pending.hasValue()) return { status: 'loading' };
    const preview = pending.value();
    return preview ? { status: 'pending', preview } : { status: 'none' };
  });

  return { state, reload: () => pending.reload() };
}

/** Reading a preview by id: loading, or what the server answered (see `PreviewRead`). */
export type PreviewReadState = { readonly kind: 'loading' } | PreviewRead;

/**
 * Reads a stored preview by its opaque id (`GET /orders/previews/{previewId}`).
 * Must run in an injection context. Re-reads when the id changes; `reload()`
 * reads again after a failure.
 */
export function injectPreview(previewId: () => string | undefined) {
  const preview = httpResource<Preview>(() => {
    const id = previewId();
    return id ? previewUrl(id) : undefined;
  });

  const state = computed<PreviewReadState>(() => {
    if (preview.status() === 'error') {
      const error = preview.error();
      return previewProblem(statusOf(error), bodyOf(error));
    }
    if (preview.isLoading() || !preview.hasValue()) return { kind: 'loading' };
    return { kind: 'ready', preview: preview.value() };
  });

  return { state, reload: () => preview.reload() };
}

/** The instruments list (for the trading currency the review shows prices and the exchange rate in). */
export function injectInstruments() {
  const instruments = httpResource<Instrument[]>(() => `${FINANCE_API}/instruments`);
  return {
    instruments: computed(() => (instruments.hasValue() ? instruments.value() : undefined)),
    failed: computed(() => instruments.status() === 'error'),
    reload: () => instruments.reload(),
  };
}

/** The order list (BO-1, BO-2): loading, error, empty (200 `[]`), or the orders in the server's order. */
export type OrdersState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'empty' }
  | { readonly status: 'ready'; readonly orders: readonly Order[] };

/**
 * Reads the client's orders (`GET /orders`). Must run in an injection context.
 * BO-1: read on every entry (a new view asks again) and on `reload()`; never
 * cached, stored or polled. While a reload runs the state is `loading`.
 */
export function injectOrders() {
  const orders = httpResource<Order[]>(() => ORDERS);

  const state = computed<OrdersState>(() => {
    if (orders.status() === 'error') return { status: 'error' };
    if (orders.isLoading() || !orders.hasValue()) return { status: 'loading' };
    const list = orders.value();
    return list.length === 0 ? { status: 'empty' } : { status: 'ready', orders: list };
  });

  return { state, reload: () => orders.reload() };
}

/** Reading one order: loading, or what the server answered (see `OrderRead`). */
export type OrderReadState = { readonly kind: 'loading' } | OrderRead;

/**
 * Reads one placed order by its reference (`GET /orders/{orderId}`). Must run
 * in an injection context. Re-reads when the reference changes and on
 * `reload()`. `replace(order)` puts an order the server returned after a change
 * on screen in place of the one read (BO-6: replaced entirely, never merged).
 */
export function injectOrder(orderId: () => string | undefined) {
  const order = httpResource<Order>(() => {
    const id = orderId();
    return id ? orderUrl(id) : undefined;
  });

  const state = computed<OrderReadState>(() => {
    if (order.status() === 'error') return orderReadProblem(statusOf(order.error()));
    if (order.isLoading() || !order.hasValue()) return { kind: 'loading' };
    return { kind: 'ready', order: order.value() };
  });

  return {
    state,
    reload: () => order.reload(),
    replace: (current: Order) => order.set(current),
  };
}
