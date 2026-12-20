import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, linkedSignal, resource } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { form, FormField } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  Confirmation,
  FinanceApi,
  injectInstruments,
  injectPreview,
  Instrument,
  OrderDraftRequest,
  OrderStatus,
  Preview,
  RejectionReason,
} from '@lab/finance-data-access';
import { majorOf, stepPosition, StepPosition } from '@lab/finance-domain';
import { LabButton } from '@lab/shared-ui';
import { map } from 'rxjs';
import { bankingFeatures } from './features';
import { focusOnChange } from './focus-on-change';
import { MoneyPipe } from './money.pipe';
import { OrderFlow } from './order-flow';
import { OrderRejected } from './order-rejected';
import { SIDE_TEXT, STATUS_TEXT, STEP_TEXT, TYPE_TEXT } from './order-texts';

type Step = 'review' | 'documents';

/** Everything the review route can show (spec banking-review-server-preview, States and entry contract). */
type ReviewView =
  | { readonly kind: 'loading' }
  | { readonly kind: 'load-error' }
  | { readonly kind: 'review'; readonly step: Step; readonly preview: Preview; readonly instrument: Instrument; readonly position: StepPosition }
  | { readonly kind: 'placed'; readonly orderId: string; readonly orderStatus: OrderStatus; readonly position: StepPosition | null }
  | { readonly kind: 'already-placed'; readonly orderId: string; readonly orderStatus: OrderStatus }
  | { readonly kind: 'rejected'; readonly reason: RejectionReason; readonly draft?: OrderDraftRequest }
  | { readonly kind: 'expired'; readonly draft?: OrderDraftRequest }
  | { readonly kind: 'not-found' };

/** What the server decided about a preview (a failure is not a decision: it leaves the review with Try again). */
type Decided = Exclude<Confirmation, { kind: 'failed' }>;

/** Sending the confirmation: idle, in flight (Confirm order disabled and busy), or failed (Try again with the same id). */
type Placing = 'idle' | 'busy' | 'failed';

/**
 * Review, documents and confirmation of one stored preview, identified only by
 * the opaque id in the URL (T-9, T-10). The preview is read from the server on
 * entry; the server decides expiry, re-validation and single use. The KID tick
 * lives only in this component (cleared on reload, BR-10).
 */
@Component({
  selector: 'banking-review-page',
  imports: [DatePipe, DecimalPipe, FormField, LabButton, MoneyPipe, OrderRejected, RouterLink],
  template: `
    <h1>Buy or sell</h1>
    @let v = view();
    @switch (v.kind) {
      @case ('loading') {
        <p class="state" role="status">Loading your order review…</p>
      }
      @case ('load-error') {
        <section class="card" role="alert">
          <p data-focus tabindex="-1">We couldn't load your order review.</p>
          <button labButton type="button" (click)="reload()">Try again</button>
        </section>
      }
      @case ('review') {
        <!-- After a placing failure focus goes to the error, not back to the step indicator. -->
        <p class="steps" tabindex="-1" [attr.data-focus]="placing() === 'failed' ? null : ''">Step {{ v.position.number }} of {{ v.position.total }}: {{ stepText[v.step] }}</p>
        @let p = v.preview;
        @if (v.step === 'review') {
          <dl class="rows card">
            <div><dt>Instrument</dt><dd>{{ p.instrumentName }} ({{ p.draft.symbol }})</dd></div>
            <div><dt>Side</dt><dd>{{ sideText[p.draft.side] }}</dd></div>
            <div><dt>Quantity</dt><dd>{{ p.draft.quantity }}</dd></div>
            <div><dt>Order type</dt><dd>{{ typeText[p.draft.type] }}</dd></div>
            @if (p.draft.type !== 'market' && p.draft.price !== undefined) {
              <div>
                <dt>{{ p.draft.type === 'limit' ? 'Limit price' : 'Stop price' }}</dt>
                <dd>{{ p.draft.price | number: '1.2-6' }} {{ v.instrument.currency }}</dd>
              </div>
            }
            <div><dt>Estimated value</dt><dd>{{ p.estimatedValue | money }}</dd></div>
            <div><dt>Fees</dt><dd>{{ p.fees | money }}</dd></div>
            <div><dt>Estimated total</dt><dd>{{ p.estimatedTotal | money }}</dd></div>
            @if (p.fxRate !== undefined) {
              <div>
                <dt>Exchange rate</dt>
                <dd>1 {{ majorOf(v.instrument.currency) }} = {{ p.fxRate | number: '1.6-6' }} {{ p.estimatedTotal.currency }}</dd>
              </div>
            }
          </dl>
          <p class="expiry">Valid until {{ p.expiresAt | date: 'HH:mm' }}</p>
        } @else {
          <section class="card documents">
            <p>Before you confirm, read the Key Information Document for this product.</p>
            <label class="consent">
              <input type="checkbox" [formField]="consentForm.kidAccepted" />
              I have read the Key Information Document (KID) and accept it.
            </label>
          </section>
        }

        @switch (placing()) {
          @case ('failed') {
            <section class="card" role="alert">
              <p data-focus tabindex="-1">We couldn't confirm whether your order was placed.</p>
              <button labButton variant="primary" type="button" (click)="confirm(v.preview, v.step)">Try again</button>
            </section>
          }
          @default {
            <div class="actions">
              @if (v.step === 'review' && p.consentRequired) {
                <button labButton variant="primary" type="button" (click)="toDocuments()">Continue</button>
              } @else {
                <button
                  labButton
                  variant="primary"
                  type="button"
                  [disabled]="busy() || (v.step === 'documents' && !consent().kidAccepted)"
                  [busy]="busy()"
                  (click)="confirm(v.preview, v.step)"
                >
                  Confirm order
                </button>
              }
              @if (v.step === 'documents') {
                <button labButton type="button" [disabled]="busy()" (click)="toReview()">Back</button>
              } @else {
                <button labButton type="button" [disabled]="busy()" (click)="backToTicket()">Back to ticket</button>
              }
            </div>
            @if (busy()) {
              <p class="state" role="status">Placing your order…</p>
            }
          }
        }
      }
      @case ('placed') {
        @if (v.position; as position) {
          <p class="steps">Step {{ position.number }} of {{ position.total }}: {{ stepText.confirmation }}</p>
        }
        <section class="card" role="status">
          <h2 data-focus tabindex="-1">Order placed</h2>
          <p>Reference: {{ v.orderId }}</p>
          <p>Status: {{ statusText[v.orderStatus] }}</p>
          @if (features.value()?.ordersList !== false) {
            <p><a routerLink="orders" [relativeTo]="route.parent">View your orders</a></p>
          }
        </section>
      }
      @case ('already-placed') {
        <section class="card" role="status">
          <h2 data-focus tabindex="-1">This order has already been placed</h2>
          <p>Reference: {{ v.orderId }}</p>
          <p>Status: {{ statusText[v.orderStatus] }}</p>
          @if (features.value()?.ordersList !== false) {
            <p><a routerLink="orders" [relativeTo]="route.parent">View your orders</a></p>
          }
        </section>
      }
      @case ('rejected') {
        <banking-order-rejected [reason]="v.reason" (back)="backToTicket()" />
      }
      @case ('expired') {
        <section class="card" role="alert">
          <p data-focus tabindex="-1">This order review has expired. Review your order again to get a current price.</p>
          <button labButton type="button" (click)="backToTicket()">Back to ticket</button>
        </section>
      }
      @case ('not-found') {
        <section class="card" role="alert">
          <p data-focus tabindex="-1">We couldn't find this order review. It may have been discarded or replaced by a newer one.</p>
          <button labButton type="button" (click)="backToTicket()">Back to ticket</button>
        </section>
      }
    }
  `,
  styles: `
    h1 { margin: 0 0 .25rem; }
    h2 { margin: 0 0 .25rem; font-size: 1.1rem; }
    [data-focus]:focus { outline: none; }
    .state { color: var(--lab-muted); max-width: 28rem; }
    .steps { margin: 0 0 .75rem; color: var(--lab-muted); font-weight: 600; }
    .card { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; max-width: 28rem; background: var(--lab-surface); }
    .card p { margin: 0 0 .5rem; }
    .rows { display: grid; gap: .4rem; margin: 0; }
    .rows div { display: flex; justify-content: space-between; gap: 1rem; }
    dt { font-weight: 600; }
    dd { margin: 0; text-align: right; }
    .expiry { margin: .75rem 0; color: var(--lab-muted); }
    .consent { display: flex; gap: .5rem; align-items: flex-start; font-weight: 600; }
    .actions { display: flex; gap: .75rem; margin-top: 1rem; }
  `,
})
export class ReviewPage {
  /** Feature flags (features.json): the order list can ship hidden. */
  protected readonly features = resource({ loader: () => bankingFeatures() });
  private readonly router = inject(Router);
  protected readonly route = inject(ActivatedRoute);
  private readonly api = inject(FinanceApi);
  private readonly flow = inject(OrderFlow);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly sideText = SIDE_TEXT;
  protected readonly typeText = TYPE_TEXT;
  protected readonly statusText = STATUS_TEXT;
  protected readonly stepText = STEP_TEXT;
  protected readonly majorOf = majorOf;

  private readonly step: Step = this.route.snapshot.data['step'] === 'documents' ? 'documents' : 'review';
  protected readonly previewId = toSignal(this.route.paramMap.pipe(map((params) => params.get('previewId') ?? undefined)), {
    initialValue: this.route.snapshot.paramMap.get('previewId') ?? undefined,
  });

  /**
   * Leaving the review (Back to ticket or the browser's back button) keeps the draft for the ticket (BR-6 exception).
   * Registered before the resources below: destroy callbacks run in order, so the view is still readable here.
   */
  private readonly keepDraftOnLeave = this.destroyRef.onDestroy(() => {
    const id = this.previewId();
    if (id) this.flow.leaveReview(id, this.draftToKeep());
  });

  private readonly read = injectPreview(this.previewId);
  private readonly instruments = injectInstruments();

  /** The server's answer to Confirm order, when it decided something (not on a failure). Reset per preview id. */
  private readonly confirmation = linkedSignal<string | undefined, Decided | null>({ source: this.previewId, computation: () => null });
  protected readonly placing = linkedSignal<string | undefined, Placing>({ source: this.previewId, computation: () => 'idle' });
  protected readonly busy = computed(() => this.placing() === 'busy');

  /** BR-10: the KID acceptance, in memory only. */
  protected readonly consent = linkedSignal({ source: this.previewId, computation: () => ({ kidAccepted: false }) });
  protected readonly consentForm = form(this.consent);

  protected readonly view = computed<ReviewView>(() => {
    const decided = this.confirmation();
    const read = this.read.state();
    const consentRequired = read.kind === 'ready' && read.preview.consentRequired;
    if (decided) return this.decidedView(decided, consentRequired);

    switch (read.kind) {
      case 'loading':
        return { kind: 'loading' };
      case 'failed':
        return { kind: 'load-error' };
      case 'ready': {
        if (this.instruments.failed()) return { kind: 'load-error' };
        const instruments = this.instruments.instruments();
        if (!instruments) return { kind: 'loading' };
        // The preview does not carry the trading currency; the instruments list does (see hand-off note).
        const instrument = instruments.find((i) => i.symbol === read.preview.draft.symbol);
        if (!instrument) return { kind: 'load-error' };
        const step: Step = this.step === 'documents' && read.preview.consentRequired ? 'documents' : 'review';
        return { kind: 'review', step, preview: read.preview, instrument, position: stepPosition(step, read.preview.consentRequired)! };
      }
      default:
        return this.decidedView(read, false);
    }
  });

  constructor() {
    focusOnChange(() => `${this.view().kind}:${this.placing()}`);
  }

  protected reload(): void {
    this.read.reload();
    if (this.instruments.failed()) this.instruments.reload();
  }

  /** BR-2, BR-11: one request per press; a retry sends the same preview id. */
  protected confirm(preview: Preview, step: Step): void {
    if (this.placing() === 'busy') return;
    this.placing.set('busy');
    const consentAccepted = step === 'documents' && preview.consentRequired && this.consent().kidAccepted;
    this.api
      .confirm(preview.previewId, consentAccepted, preview.draft)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((outcome) => {
        if (outcome.kind === 'failed') {
          this.placing.set('failed');
          return;
        }
        this.placing.set('idle');
        this.confirmation.set(outcome);
      });
  }

  protected toDocuments(): void {
    void this.router.navigate(['review', this.previewId(), 'documents'], { relativeTo: this.route.parent });
  }

  protected toReview(): void {
    void this.router.navigate(['review', this.previewId()], { relativeTo: this.route.parent });
  }

  protected backToTicket(): void {
    void this.router.navigate(['.'], { relativeTo: this.route.parent });
  }

  private decidedView(outcome: Decided, consentRequired: boolean): ReviewView {
    switch (outcome.kind) {
      case 'placed':
        return { kind: 'placed', orderId: outcome.orderId, orderStatus: outcome.orderStatus, position: stepPosition('confirmation', consentRequired) };
      case 'already-placed':
        return { kind: 'already-placed', orderId: outcome.orderId, orderStatus: outcome.orderStatus };
      case 'rejected':
        return { kind: 'rejected', reason: outcome.reason, draft: outcome.draft };
      case 'expired':
        return { kind: 'expired', draft: outcome.draft };
      case 'not-found':
        return { kind: 'not-found' };
    }
  }

  /**
   * The draft the ticket shows when the client goes back: the reviewed one (only while nothing was sent),
   * or the one the server returned with a rejection or expiry.
   */
  private draftToKeep(): OrderDraftRequest | undefined {
    const view = this.view();
    switch (view.kind) {
      case 'review':
        // Once Confirm order was pressed the order may already be placed: keep nothing, so the
        // ticket runs the pending check (it offers this preview again only if it is still pending).
        return this.placing() === 'idle' ? view.preview.draft : undefined;
      case 'rejected':
      case 'expired':
        return view.draft;
      default:
        return undefined;
    }
  }
}
