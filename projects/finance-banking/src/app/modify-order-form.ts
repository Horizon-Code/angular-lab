import { DecimalPipe } from '@angular/common';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { disabled, form, FormField } from '@angular/forms/signals';
import type { Order, RejectionReason } from '@lab/finance-data-access';
import { Amendment, canChangePrice, checkAmendment, editableQuantity, isPartlyExecuted } from '@lab/finance-domain';
import { LabButton } from '@lab/shared-ui';
import { AMENDMENT_ISSUE_TEXT, executedOf, ORDERS_TEXT, priceLabel, REASON_TEXT, SIDE_TEXT, TYPE_TEXT } from './order-texts';

/** Sending the modification: idle, in flight (Save change disabled and busy), or failed (Try again with the same request). */
export type Saving = 'idle' | 'busy' | 'failed';

/** What the server said about the last modification when the form stays open with the client's entries (BO-8, AC-19). */
export type FormProblem = { readonly kind: 'rejected'; readonly reason: RejectionReason } | { readonly kind: 'invalid' };

interface Entries {
  quantity: number | null;
  price: number | null;
}

/**
 * The modify form of one placed order (spec banking-orders, T-17). Prefilled
 * from the order the server returned; the entries live only in this component
 * (a reload starts again from the server's values). The checks it blocks on
 * are the domain's (BO-5); the page sends what it emits and owns every answer.
 * Focus: the page moves it to the element marked `data-focus` (heading, 422
 * heading, 400 message, save error); a blocked save moves it here to the first
 * invalid field, or to "nothing changed".
 */
@Component({
  selector: 'banking-modify-order-form',
  imports: [DecimalPipe, FormField, LabButton],
  template: `
    @let o = order();
    <h1 tabindex="-1" [attr.data-focus]="!problem() && saving() !== 'failed' ? '' : null">Modify order {{ o.orderId }}</h1>
    <dl class="rows card">
      <div><dt>Instrument</dt><dd>{{ o.instrumentName }} ({{ o.symbol }})</dd></div>
      <div><dt>Side</dt><dd>{{ sideText[o.side] }}</dd></div>
      <div><dt>Order type</dt><dd>{{ typeText[o.type] }}</dd></div>
      @if (partly()) {
        <div><dt>Executed</dt><dd>{{ executedOf(o) }}</dd></div>
        @if (o.price !== undefined) {
          <div><dt>{{ priceLabel(o.type) }}</dt><dd>{{ o.price | number: '1.2-6' }} {{ o.tradingCurrency }}</dd></div>
        }
      }
    </dl>
    @if (partly() && o.price !== undefined) {
      <p class="hint">{{ text.partlyPriceHint }}</p>
    }

    <form class="card fields" novalidate (submit)="$event.preventDefault(); submit()">
      <div class="field">
        <label for="modify-quantity">{{ partly() ? 'Remaining quantity' : 'Quantity' }}</label>
        <input
          id="modify-quantity"
          type="number"
          inputmode="numeric"
          step="1"
          [formField]="entriesForm.quantity"
          [attr.aria-invalid]="quantityIssue() ? 'true' : null"
          [attr.aria-describedby]="quantityIssue() ? 'modify-quantity-error' : null"
        />
        @if (quantityIssue(); as issue) {
          <p id="modify-quantity-error" class="field-error">{{ issueText[issue] }}</p>
        }
      </div>

      @if (priceEditable()) {
        <div class="field">
          <label for="modify-price">{{ priceLabel(o.type) }}</label>
          <span class="with-unit">
            <input
              id="modify-price"
              type="number"
              inputmode="decimal"
              step="any"
              [formField]="entriesForm.price"
              [attr.aria-invalid]="priceIssue() ? 'true' : null"
              [attr.aria-describedby]="priceIssue() ? 'modify-price-error modify-price-unit' : 'modify-price-unit'"
            />
            <span id="modify-price-unit">{{ o.tradingCurrency }}</span>
          </span>
          @if (priceIssue(); as issue) {
            <p id="modify-price-error" class="field-error">{{ issueText[issue] }}</p>
          }
        </div>
      }

      @switch (problem()?.kind) {
        @case ('rejected') {
          <section class="outcome" role="alert">
            <h2 data-focus tabindex="-1">{{ text.rejectedHeading }}</h2>
            <p>{{ rejectedReason() }}</p>
            <p>{{ text.unchanged }}</p>
          </section>
        }
        @case ('invalid') {
          <p class="outcome" role="alert" data-focus tabindex="-1">{{ text.invalid }}</p>
        }
      }

      @if (saving() === 'failed') {
        <section class="outcome" role="alert">
          <p data-focus tabindex="-1">{{ text.saveError }}</p>
          <div class="actions">
            <button labButton variant="primary" type="button" (click)="retry.emit()">Try again</button>
            <button labButton type="button" (click)="back.emit()">Back to order</button>
          </div>
        </section>
      } @else {
        <div class="actions">
          <button labButton variant="primary" type="submit" [disabled]="busy()" [busy]="busy()">Save change</button>
          <button labButton type="button" [disabled]="busy()" (click)="back.emit()">Back to order</button>
        </div>
        @if (nothingChanged()) {
          <p class="field-error" tabindex="-1">{{ issueText['nothing-changed'] }}</p>
        }
        @if (busy()) {
          <p class="state" role="status">{{ text.saving }}</p>
        }
      }
    </form>
  `,
  styles: `
    h1 { margin: 0 0 .75rem; }
    h2 { margin: 0 0 .25rem; font-size: 1.05rem; }
    [data-focus]:focus, h1:focus, p[tabindex]:focus { outline: none; }
    .card { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; max-width: 28rem; background: var(--lab-surface); }
    .rows { display: grid; gap: .4rem; margin: 0 0 .75rem; }
    .rows div { display: flex; justify-content: space-between; gap: 1rem; }
    dt { font-weight: 600; }
    dd { margin: 0; text-align: right; }
    .hint { color: var(--lab-muted); margin: 0 0 .75rem; max-width: 28rem; }
    .fields { display: grid; gap: .9rem; }
    .field { display: grid; gap: .3rem; }
    label { font-weight: 600; font-size: .9rem; }
    .with-unit { display: flex; gap: .5rem; align-items: center; }
    input { font: inherit; padding: .45rem .6rem; border-radius: 8px; border: 1px solid var(--lab-border); background: var(--lab-bg); color: var(--lab-ink); }
    input:focus-visible { outline: 2px solid var(--lab-focus, #0f6e56); outline-offset: 2px; }
    .field-error { margin: 0; color: var(--lab-danger); }
    .outcome { margin: 0; padding: .75rem 1rem; border: 1px solid var(--lab-border); border-radius: 8px; }
    .outcome p { margin: 0 0 .5rem; }
    .state { margin: 0; color: var(--lab-muted); }
    .actions { display: flex; gap: .75rem; }
  `,
})
export class ModifyOrderForm {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly order = input.required<Order>();
  readonly saving = input<Saving>('idle');
  readonly problem = input<FormProblem | null>(null);
  /** Save change with entries the domain's checks allow: the new total, and the price only if it changed. */
  readonly save = output<Amendment>();
  readonly retry = output<void>();
  readonly back = output<void>();

  protected readonly text = ORDERS_TEXT;
  protected readonly issueText = AMENDMENT_ISSUE_TEXT;
  protected readonly sideText = SIDE_TEXT;
  protected readonly typeText = TYPE_TEXT;
  protected readonly executedOf = executedOf;
  protected readonly priceLabel = priceLabel;

  protected readonly partly = computed(() => isPartlyExecuted(this.order()));
  protected readonly priceEditable = computed(() => canChangePrice(this.order()));
  protected readonly busy = computed(() => this.saving() === 'busy');

  /** Prefilled from the order the form opened with; a later order (e.g. the one a 422 returns) keeps the entries (BO-8). */
  private readonly orderId = computed(() => this.order().orderId);
  private readonly entries = linkedSignal<string, Entries>({
    source: this.orderId,
    computation: () => {
      const order = untracked(this.order);
      return { quantity: editableQuantity(order), price: order.price ?? null };
    },
  });
  protected readonly entriesForm = form(this.entries, (path) => {
    disabled(path, () => this.saving() !== 'idle');
  });

  private readonly check = computed(() => checkAmendment(this.order(), this.entries()));
  /** Client checks are shown once Save change was pressed, and then follow the entries. */
  private readonly attempted = signal(false);
  private readonly blocked = computed(() => {
    const check = this.check();
    return this.attempted() && check.kind === 'blocked' ? check : null;
  });
  protected readonly quantityIssue = computed(() => this.blocked()?.quantity ?? null);
  protected readonly priceIssue = computed(() => this.blocked()?.price ?? null);
  protected readonly nothingChanged = computed(() => this.blocked()?.nothingChanged ?? false);

  protected readonly rejectedReason = computed(() => {
    const problem = this.problem();
    return problem?.kind === 'rejected' ? REASON_TEXT[problem.reason] : '';
  });

  /** BO-5: blocks what the app can know (nothing is sent) and moves focus to the first problem. */
  protected submit(): void {
    if (this.saving() !== 'idle') return;
    const shown = this.attempted();
    this.attempted.set(true);
    const check = this.check();
    if (check.kind === 'ok') {
      this.save.emit(check.amendment);
      return;
    }
    const focus = () => {
      const target = check.quantity ? '#modify-quantity' : check.price ? '#modify-price' : 'p.field-error[tabindex]';
      this.host.nativeElement.querySelector<HTMLElement>(target)?.focus();
    };
    // The messages are already on screen after an earlier blocked save; otherwise wait until they are.
    if (shown) focus();
    else afterNextRender(focus, { injector: this.injector });
  }
}
