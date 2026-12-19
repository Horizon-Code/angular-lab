import { DatePipe, DecimalPipe, Location } from '@angular/common';
import { Component, computed, DestroyRef, inject, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import {
  FinanceApi,
  injectOrder,
  Order,
  OrderCancellation,
  OrderCancellationOutcome,
  OrderChange,
  OrderModification,
} from '@lab/finance-data-access';
import type { Amendment } from '@lab/finance-domain';
import { LabButton } from '@lab/shared-ui';
import { filter, map } from 'rxjs';
import { focusOnChange } from './focus-on-change';
import { FormProblem, ModifyOrderForm, Saving } from './modify-order-form';
import { MoneyPipe } from './money.pipe';
import {
  cancelSummary,
  DATE_FORMAT,
  executedOf,
  ORDER_STATUS_TEXT,
  ORDERS_TEXT,
  priceLabel,
  SIDE_TEXT,
  statusNote,
  TYPE_TEXT,
} from './order-texts';

/** The message the detail shows after a change (in memory only: lost on reload or navigation). */
type Message = 'modified' | 'cancelled' | 'changed-elsewhere' | 'not-changeable';

const CONFLICT_MESSAGE = { 'order-changed': 'changed-elsewhere', 'not-changeable': 'not-changeable' } as const satisfies Record<string, Message>;

/** Everything the order's URLs can show (spec banking-orders, States). */
type OrderView =
  | { readonly kind: 'loading' }
  | { readonly kind: 'load-error' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'detail'; readonly order: Order }
  | { readonly kind: 'modify'; readonly order: Order };

/** Sending the cancellation: idle, in flight (Yes, cancel order disabled and busy), or failed (Try again with the same version). */
type Cancelling = 'idle' | 'busy' | 'failed';

/** Where focus goes on the detail when its state changes (spec "Focus"). */
type DetailFocus = 'heading' | 'message' | 'confirm' | 'cancel-error' | 'cancel-button';

/**
 * One placed order: its detail (T-16), the modify form (T-17) and the cancel
 * confirmation (T-18), identified only by the reference in the URL
 * (`…/orders/{orderId}` and `…/orders/{orderId}/modify`). The order is read from
 * the server on entry; after a change, the order the server returns replaces
 * it entirely (BO-6) and the next change carries its version. The same
 * component serves both URLs, so moving between detail and form keeps the
 * order on screen (a 409's order is what the next Modify order starts from).
 */
@Component({
  selector: 'banking-order-page',
  imports: [DatePipe, DecimalPipe, LabButton, ModifyOrderForm, MoneyPipe, RouterLink],
  template: `
    @let v = view();
    @switch (v.kind) {
      @case ('loading') {
        <p class="state" role="status">{{ text.detailLoading }}</p>
      }
      @case ('load-error') {
        <section class="card" role="alert">
          <p data-focus tabindex="-1">{{ text.detailError }}</p>
          <button labButton type="button" (click)="reload()">Try again</button>
        </section>
      }
      @case ('not-found') {
        <section class="card" role="alert">
          <p data-focus tabindex="-1">{{ text.notFound }}</p>
          <a routerLink="orders" [relativeTo]="route.parent">Back to your orders</a>
        </section>
      }
      @case ('modify') {
        <banking-modify-order-form
          [order]="v.order"
          [saving]="saving()"
          [problem]="formProblem()"
          (save)="modify(v.order, $event)"
          (retry)="retryModify()"
          (back)="toDetail()"
        />
      }
      @case ('detail') {
        @let o = v.order;
        @let focus = detailFocus();
        <a class="back" routerLink="orders" [relativeTo]="route.parent">Back to your orders</a>
        <div class="title">
          <h1 tabindex="-1" [attr.data-focus]="focus === 'heading' ? '' : null">Order {{ o.orderId }}</h1>
          <button labButton type="button" [disabled]="changing()" (click)="reload()">Refresh</button>
        </div>

        @switch (message()) {
          @case ('modified') {
            <p class="message" role="status" tabindex="-1" [attr.data-focus]="focus === 'message' ? '' : null">{{ text.modified }}</p>
          }
          @case ('cancelled') {
            <p class="message" role="status" tabindex="-1" [attr.data-focus]="focus === 'message' ? '' : null">{{ text.cancelled }}</p>
          }
          @case ('changed-elsewhere') {
            <p class="message" role="alert" tabindex="-1" [attr.data-focus]="focus === 'message' ? '' : null">{{ text.changedElsewhere }}</p>
          }
          @case ('not-changeable') {
            <p class="message" role="alert" tabindex="-1" [attr.data-focus]="focus === 'message' ? '' : null">{{ text.notChangeable }}</p>
          }
        }

        <dl class="rows card">
          <div><dt>Status</dt><dd>{{ statusText[o.status] }}</dd></div>
          <div><dt>Instrument</dt><dd>{{ o.instrumentName }} ({{ o.symbol }})</dd></div>
          <div><dt>Side</dt><dd>{{ sideText[o.side] }}</dd></div>
          <div><dt>Order type</dt><dd>{{ typeText[o.type] }}</dd></div>
          <div><dt>Quantity</dt><dd>{{ o.quantity }}</dd></div>
          <div><dt>Executed</dt><dd>{{ executedOf(o) }}</dd></div>
          @if (o.changeable) {
            <div><dt>Remaining</dt><dd>{{ o.remainingQuantity }}</dd></div>
          }
          @if (o.price !== undefined) {
            <div><dt>{{ priceLabel(o.type) }}</dt><dd>{{ o.price | number: '1.2-6' }} {{ o.tradingCurrency }}</dd></div>
          }
          @if (o.averageExecutedPrice !== undefined) {
            <div><dt>Average executed price</dt><dd>{{ o.averageExecutedPrice | number: '1.2-6' }} {{ o.tradingCurrency }}</dd></div>
          }
          <div><dt>Estimated total</dt><dd>{{ o.estimatedTotal | money }}</dd></div>
          <div><dt>Fees charged</dt><dd>{{ o.feesCharged | money }}</dd></div>
          <div><dt>Placed</dt><dd>{{ o.createdAt | date: dateFormat }}</dd></div>
          <div><dt>Last updated</dt><dd>{{ o.updatedAt | date: dateFormat }}</dd></div>
        </dl>
        @if (statusNote(o); as note) {
          <p class="note">{{ note }}</p>
        }

        @if (o.changeable) {
          @if (confirming()) {
            <section class="card confirm" aria-labelledby="cancel-heading">
              <h2 id="cancel-heading" tabindex="-1" [attr.data-focus]="focus === 'confirm' ? '' : null">{{ text.cancelHeading }}</h2>
              <p>{{ cancelSummary(o) }}</p>
              @if (cancelling() === 'failed') {
                <div role="alert">
                  <p tabindex="-1" [attr.data-focus]="focus === 'cancel-error' ? '' : null">{{ text.cancelError }}</p>
                  <button labButton variant="primary" type="button" (click)="retryCancel()">Try again</button>
                </div>
              } @else {
                <div class="actions">
                  <button labButton variant="primary" type="button" [disabled]="changing()" [busy]="changing()" (click)="cancel(o)">
                    Yes, cancel order
                  </button>
                  <button labButton type="button" [disabled]="changing()" (click)="keepOrder()">Keep order</button>
                </div>
                @if (changing()) {
                  <p class="state" role="status">{{ text.cancelling }}</p>
                }
              }
            </section>
          } @else {
            <div class="actions">
              <button labButton type="button" (click)="toModify()">Modify order</button>
              <button labButton type="button" [attr.data-focus]="focus === 'cancel-button' ? '' : null" (click)="openCancel()">
                Cancel order
              </button>
            </div>
          }
        }
      }
    }
  `,
  styles: `
    h1 { margin: 0; }
    h2 { margin: 0 0 .25rem; font-size: 1.1rem; }
    h1:focus, h2:focus, p[tabindex]:focus { outline: none; }
    a:focus-visible { outline: 2px solid var(--lab-focus, #0f6e56); outline-offset: 2px; }
    .back { display: inline-block; margin-bottom: .5rem; }
    .title { display: flex; gap: 1rem; align-items: center; margin-bottom: .75rem; }
    .state { color: var(--lab-muted); max-width: 28rem; }
    .card { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; max-width: 28rem; background: var(--lab-surface); }
    .card p { margin: 0 0 .5rem; }
    .message { max-width: 28rem; margin: 0 0 .75rem; padding: .6rem .8rem; border-radius: 8px; border: 1px solid var(--lab-border); font-weight: 600; }
    .rows { display: grid; gap: .4rem; margin: 0; }
    .rows div { display: flex; justify-content: space-between; gap: 1rem; }
    dt { font-weight: 600; }
    dd { margin: 0; text-align: right; }
    .note { max-width: 28rem; margin: .75rem 0; }
    .confirm { margin-top: 1rem; }
    .actions { display: flex; gap: .75rem; margin-top: 1rem; }
  `,
})
export class OrderPage {
  private readonly router = inject(Router);
  protected readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly api = inject(FinanceApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly text = ORDERS_TEXT;
  protected readonly sideText = SIDE_TEXT;
  protected readonly typeText = TYPE_TEXT;
  protected readonly statusText = ORDER_STATUS_TEXT;
  protected readonly dateFormat = DATE_FORMAT;
  protected readonly executedOf = executedOf;
  protected readonly priceLabel = priceLabel;
  protected readonly statusNote = statusNote;
  protected readonly cancelSummary = cancelSummary;

  protected readonly orderId = toSignal(this.route.paramMap.pipe(map((params) => params.get('orderId') ?? undefined)), {
    initialValue: this.route.snapshot.paramMap.get('orderId') ?? undefined,
  });
  /** Which of the order's URLs is shown: the detail or `…/modify`. */
  private readonly onModifyUrl = signal(this.isModifyUrl());

  private readonly read = injectOrder(this.orderId);
  /** A 404 to a change: the order is not (or no longer) the client's. */
  private readonly lostOrder = linkedSignal({ source: this.orderId, computation: () => false });

  protected readonly message = linkedSignal<string | undefined, Message | null>({ source: this.orderId, computation: () => null });
  /** Modify form state, reset whenever the form opens or closes. */
  private readonly formKey = computed(() => `${this.orderId()}:${this.onModifyUrl()}`);
  protected readonly saving = linkedSignal<string, Saving>({ source: this.formKey, computation: () => 'idle' });
  protected readonly formProblem = linkedSignal<string, FormProblem | null>({ source: this.formKey, computation: () => null });
  /** Cancel confirmation (in-page, BO-9; not a URL: a reload closes it). */
  protected readonly confirming = linkedSignal({ source: this.formKey, computation: () => false });
  protected readonly cancelling = linkedSignal<string, Cancelling>({ source: this.formKey, computation: () => 'idle' });
  /** Keep order returns focus to Cancel order. */
  private readonly kept = linkedSignal({ source: this.formKey, computation: () => false });

  /** The form was opened with Modify order on this order's detail (not by a deep link or a reload). */
  private formOpenedHere = false;
  private readonly followUrl = this.router.events
    .pipe(
      filter((event) => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef),
    )
    .subscribe(() => {
      const onModify = this.isModifyUrl();
      this.onModifyUrl.set(onModify);
      // Leaving the form by any route (Back to order, the browser's back button, a link) ends "opened here".
      if (!onModify) this.formOpenedHere = false;
    });

  /** The exact requests last sent, so Try again resends them unchanged (BO-11). */
  private lastModification: { readonly orderId: string; readonly request: OrderModification } | null = null;
  private lastCancellation: { readonly orderId: string; readonly request: OrderCancellation } | null = null;

  protected readonly changing = computed(() => this.saving() === 'busy' || this.cancelling() === 'busy');

  protected readonly view = computed<OrderView>(() => {
    if (this.lostOrder()) return { kind: 'not-found' };
    const read = this.read.state();
    switch (read.kind) {
      case 'loading':
        return { kind: 'loading' };
      case 'failed':
        return { kind: 'load-error' };
      case 'not-found':
        return { kind: 'not-found' };
      case 'ready':
        // A deep link to the form of an order that can no longer change shows the detail with its note.
        return this.onModifyUrl() && read.order.changeable ? { kind: 'modify', order: read.order } : { kind: 'detail', order: read.order };
    }
  });

  protected readonly detailFocus = computed<DetailFocus>(() => {
    if (this.confirming()) return this.cancelling() === 'failed' ? 'cancel-error' : 'confirm';
    if (this.message()) return 'message';
    return this.kept() ? 'cancel-button' : 'heading';
  });

  constructor() {
    focusOnChange(() =>
      [this.view().kind, this.detailFocus(), this.message(), this.saving(), this.formProblem()?.kind, this.cancelling()].join(':'),
    );
  }

  /** Refresh and Try again: read the order from the server again; messages and the confirmation go. */
  protected reload(): void {
    this.clearDetailState();
    this.read.reload();
  }

  protected toModify(): void {
    this.clearDetailState();
    this.formOpenedHere = true;
    void this.router.navigate(['modify'], { relativeTo: this.route });
  }

  /**
   * Back to order, or the form closing after an answer: the detail of the same order. When Modify order
   * opened the form, history goes back to that detail; after a deep link the form's entry is replaced.
   * Nothing happens when the form's URL is no longer showing (the answer arrived after the client left it).
   */
  protected toDetail(): void {
    // The client already left the form (e.g. the browser's back button while saving): the detail is showing.
    if (!this.onModifyUrl()) return;
    if (this.formOpenedHere) {
      this.formOpenedHere = false;
      this.location.back();
      return;
    }
    void this.router.navigate(['.'], { relativeTo: this.route, replaceUrl: true });
  }

  protected openCancel(): void {
    this.clearDetailState();
    this.confirming.set(true);
  }

  protected keepOrder(): void {
    this.confirming.set(false);
    this.kept.set(true);
  }

  /** BO-4, BO-6, BO-11: one request per press, with the version on screen. */
  protected modify(order: Order, amendment: Amendment): void {
    this.lastModification = { orderId: order.orderId, request: { ...amendment, expectedVersion: order.version } };
    this.sendModification();
  }

  protected retryModify(): void {
    this.sendModification();
  }

  /** BO-9 – BO-11: one request per press, with the version on screen. */
  protected cancel(order: Order): void {
    this.lastCancellation = { orderId: order.orderId, request: { expectedVersion: order.version } };
    this.sendCancellation();
  }

  protected retryCancel(): void {
    this.sendCancellation();
  }

  private sendModification(): void {
    const last = this.lastModification;
    if (!last || this.saving() === 'busy') return;
    this.saving.set('busy');
    this.formProblem.set(null);
    this.api
      .modifyOrder(last.orderId, last.request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((outcome) => this.modified(outcome));
  }

  private modified(outcome: OrderChange): void {
    switch (outcome.kind) {
      case 'failed':
        this.saving.set('failed');
        return;
      case 'invalid':
        this.saving.set('idle');
        this.formProblem.set({ kind: 'invalid' });
        return;
      case 'rejected':
        // BO-8: the form stays with the client's entries; the order the server returned replaces the one on screen.
        if (outcome.order) this.read.replace(outcome.order);
        this.saving.set('idle');
        this.formProblem.set({ kind: 'rejected', reason: outcome.reason });
        return;
      case 'not-found':
        this.lostOrder.set(true);
        return;
      case 'changed':
        this.showAnswer(outcome.order, 'modified');
        this.toDetail();
        return;
      case 'order-changed':
      case 'not-changeable':
        // BO-7: the form closes; the detail shows the order as it is now and why nothing changed.
        this.showAnswer(outcome.order, CONFLICT_MESSAGE[outcome.kind]);
        this.toDetail();
        return;
    }
  }

  private sendCancellation(): void {
    const last = this.lastCancellation;
    if (!last || this.cancelling() === 'busy') return;
    this.cancelling.set('busy');
    this.api
      .cancelOrder(last.orderId, last.request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((outcome) => this.cancelled(outcome));
  }

  private cancelled(outcome: OrderCancellationOutcome): void {
    switch (outcome.kind) {
      case 'failed':
        this.cancelling.set('failed');
        return;
      case 'not-found':
        this.lostOrder.set(true);
        return;
      case 'changed':
      case 'order-changed':
      case 'not-changeable':
        this.cancelling.set('idle');
        this.confirming.set(false);
        this.showAnswer(outcome.order, outcome.kind === 'changed' ? 'cancelled' : CONFLICT_MESSAGE[outcome.kind]);
        return;
    }
  }

  /** BO-6, BO-7: the order from the answer replaces the one on screen, with the message for that answer. */
  private showAnswer(order: Order, message: Message): void {
    this.read.replace(order);
    this.kept.set(false);
    this.message.set(message);
  }

  private clearDetailState(): void {
    this.message.set(null);
    this.kept.set(false);
    this.confirming.set(false);
    this.cancelling.set('idle');
  }

  private isModifyUrl(): boolean {
    return this.route.snapshot.firstChild?.data['view'] === 'modify';
  }
}
