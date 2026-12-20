import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, ElementRef, inject, resource, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FinanceApi, injectPendingPreview, injectTicketData, OrderDraftRequest, Preview, RejectionReason } from '@lab/finance-data-access';
import { LabButton } from '@lab/shared-ui';
import { bankingFeatures } from './features';
import { focusOnChange } from './focus-on-change';
import { MoneyPipe } from './money.pipe';
import { OrderFlow } from './order-flow';
import { OrderRejected } from './order-rejected';
import { OrderTicket } from './order-ticket';
import { SIDE_TEXT } from './order-texts';

/** Entering the ticket (BR-6): the pending check first, then the resume prompt or the ticket. */
type Entry = 'checking' | 'check-error' | 'prompt' | 'ticket';

/** Creating the preview from the ticket (BR-1, BR-11). There is no preview id yet, so these views live on the ticket route. */
type Creation =
  | { readonly kind: 'idle' }
  | { readonly kind: 'creating' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'rejected'; readonly reason: RejectionReason };

type Discarding = 'idle' | 'busy' | 'failed';

/**
 * Buy/sell page (spec banking-review AC-1 – AC-4; banking-review-server-preview
 * T-8 and the preview creation of T-9). On entry it asks the server whether a
 * preview is pending and lets the client continue or discard it; it never
 * resumes or discards on its own. Coming back from a review keeps that draft.
 */
@Component({
  selector: 'banking-ticket-page',
  imports: [DatePipe, LabButton, MoneyPipe, OrderRejected, OrderTicket, RouterLink],
  template: `
    <h1 #heading tabindex="-1" [attr.data-focus]="formShown() ? '' : null">Buy or sell</h1>
    <!-- Spec banking-orders, entry points: in every state of the ticket. -->
    @if (features.value()?.ordersList !== false) {
      <p class="orders-link"><a routerLink="orders">Your orders</a></p>
    }
    @switch (entry()) {
      @case ('checking') {
        <p class="state" role="status">Checking for an order in progress…</p>
      }
      @case ('check-error') {
        <section class="state error" role="alert">
          <p data-focus tabindex="-1">We couldn't check whether you have an order in progress.</p>
          <button labButton type="button" (click)="recheck()">Try again</button>
        </section>
      }
      @case ('prompt') {
        @if (pendingPreview(); as p) {
          <section class="card" aria-labelledby="resume-heading">
            <h2 id="resume-heading" tabindex="-1" [attr.data-focus]="discarding() === 'idle' ? '' : null">
              You have an order waiting for confirmation
            </h2>
            <p>
              {{ sideText[p.draft.side] }} {{ p.draft.quantity }} {{ p.instrumentName }}, {{ p.draft.type }} order. Estimated total
              {{ p.estimatedTotal | money }}. Valid until {{ p.expiresAt | date: 'HH:mm' }}.
            </p>
            <p>Do you want to continue with it or discard it?</p>
            <div class="actions">
              <button labButton variant="primary" type="button" [disabled]="discarding() === 'busy'" (click)="continuePending(p)">Continue</button>
              <button labButton type="button" [disabled]="discarding() === 'busy'" [busy]="discarding() === 'busy'" (click)="discard(p)">
                Discard
              </button>
            </div>
            @switch (discarding()) {
              @case ('busy') {
                <p class="state" role="status">Discarding your order in progress…</p>
              }
              @case ('failed') {
                <div class="inline-error" role="alert">
                  <p data-focus tabindex="-1">We couldn't discard your order in progress.</p>
                  <button labButton type="button" (click)="discard(p)">Try again</button>
                </div>
              }
            }
          </section>
        }
      }
      @case ('ticket') {
        @let c = creation();
        @switch (c.kind) {
          @case ('creating') {
            <p class="state" role="status">Checking your order with the bank…</p>
          }
          @case ('failed') {
            <section class="state error" role="alert">
              <p data-focus tabindex="-1">We couldn't check your order with the bank.</p>
              <div class="actions">
                <button labButton variant="primary" type="button" (click)="createPreview()">Try again</button>
                <button labButton type="button" (click)="backToTicket()">Back to ticket</button>
              </div>
            </section>
          }
          @case ('rejected') {
            <banking-order-rejected [reason]="c.reason" (back)="backToTicket()" />
          }
          @case ('idle') {
            @let state = data.state();
            @switch (state.status) {
              @case ('loading') {
                <p class="state" role="status">Loading instruments and your cash account…</p>
              }
              @case ('error') {
                <section class="state error" role="alert">
                  <p>We couldn't load your instruments and cash account.</p>
                  <button labButton type="button" (click)="retry()">Try again</button>
                </section>
              }
              @case ('empty') {
                <p class="state" role="status">There are no instruments available to trade right now.</p>
              }
              @case ('ready') {
                <banking-order-ticket
                  [instruments]="state.data.instruments"
                  [cashAccount]="state.data.cashAccount"
                  [rates]="state.data.rates"
                  [draft]="draft()"
                  (review)="review($event)"
                />
              }
            }
          }
        }
      }
    }
  `,
  styles: `
    h1 { margin: 0 0 .25rem; }
    h1:focus, [data-focus]:focus { outline: none; }
    .orders-link { margin: 0 0 .75rem; }
    h2 { margin: 0 0 .5rem; font-size: 1.1rem; }
    .state { color: var(--lab-muted); max-width: 28rem; }
    .error { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; color: var(--lab-ink); }
    .error p, .inline-error p { margin: 0 0 .75rem; }
    .card { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; max-width: 28rem; background: var(--lab-surface); }
    .card > p { margin: 0 0 .5rem; }
    .actions { display: flex; gap: .75rem; }
    .inline-error { margin-top: .75rem; }
  `,
})
export class TicketPage {
  /** Feature flags (features.json): the order list can ship hidden. */
  protected readonly features = resource({ loader: () => bankingFeatures() });
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(FinanceApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected readonly sideText = SIDE_TEXT;

  /** BR-6 exception: back from that preview's review in the same visit → its draft, no prompt, no pending check. */
  private readonly returningDraft = inject(OrderFlow).takeReturningDraft(this.router.currentNavigation()?.previousNavigation?.finalUrl ?? undefined);

  /** The entries the ticket starts from: the returning draft, or the last draft sent from here. */
  protected readonly draft = signal<OrderDraftRequest | null>(this.returningDraft);

  protected readonly data = injectTicketData();
  private readonly pending = injectPendingPreview(() => this.returningDraft === null);
  /** The pending check no longer applies: the client came back from a review, or discarded the pending preview. */
  private readonly entered = signal(this.returningDraft !== null);
  protected readonly discarding = signal<Discarding>('idle');
  protected readonly creation = signal<Creation>({ kind: 'idle' });

  protected readonly entry = computed<Entry>(() => {
    if (this.entered()) return 'ticket';
    switch (this.pending.state().status) {
      case 'loading':
        return 'checking';
      case 'error':
        return 'check-error';
      case 'pending':
        return 'prompt';
      case 'none':
        return 'ticket';
    }
  });

  protected readonly pendingPreview = computed(() => {
    const state = this.pending.state();
    return state.status === 'pending' ? state.preview : null;
  });

  protected readonly formShown = computed(
    () => this.entry() === 'ticket' && this.creation().kind === 'idle' && this.data.state().status === 'ready',
  );

  constructor() {
    focusOnChange(() => [this.entry(), this.discarding(), this.creation().kind, this.data.state().status].join(':'));
  }

  /** The Try again button disappears on retry: keep keyboard focus on the page heading. */
  protected retry(): void {
    this.heading().nativeElement.focus();
    this.data.reload();
  }

  protected recheck(): void {
    this.heading().nativeElement.focus();
    this.pending.reload();
  }

  protected continuePending(preview: Preview): void {
    void this.router.navigate(['review', preview.previewId], { relativeTo: this.route.parent });
  }

  protected discard(preview: Preview): void {
    if (this.discarding() === 'busy') return;
    this.discarding.set('busy');
    this.api
      .discardPreview(preview.previewId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((outcome) => {
        if (outcome.kind === 'failed') {
          this.discarding.set('failed');
          return;
        }
        this.discarding.set('idle');
        this.draft.set(null);
        this.entered.set(true);
      });
  }

  protected review(draft: OrderDraftRequest): void {
    this.draft.set(draft);
    this.createPreview();
  }

  /** BR-1: the server prices and stores the draft; the review step's URL then carries only the preview id. */
  protected createPreview(): void {
    const draft = this.draft();
    if (!draft || this.creation().kind === 'creating') return;
    // The pressed button disappears while the bank checks the order: keep keyboard focus on the page heading.
    this.heading().nativeElement.focus();
    this.creation.set({ kind: 'creating' });
    this.api
      .createPreview(draft)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((outcome) => {
        switch (outcome.kind) {
          case 'created':
            void this.router.navigate(['review', outcome.previewId], { relativeTo: this.route.parent });
            return;
          case 'rejected':
            this.creation.set({ kind: 'rejected', reason: outcome.reason });
            return;
          case 'failed':
            this.creation.set({ kind: 'failed' });
            return;
        }
      });
  }

  /** BR-11: back to the ticket with every entry kept. */
  protected backToTicket(): void {
    this.creation.set({ kind: 'idle' });
  }
}
