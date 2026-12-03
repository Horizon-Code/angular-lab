import { Component, input, output } from '@angular/core';
import type { RejectionReason } from '@lab/finance-data-access';
import { LabButton } from '@lab/shared-ui';
import { REASON_TEXT } from './order-texts';

/** BR-11: the bank's rejection (at preview or at confirmation), in plain language, with a way back to the ticket. */
@Component({
  selector: 'banking-order-rejected',
  imports: [LabButton],
  template: `
    <section class="outcome" role="alert">
      <h2 data-focus tabindex="-1">The bank did not accept your order</h2>
      <p>{{ reasonText[reason()] }}</p>
      <button labButton type="button" (click)="back.emit()">Back to ticket</button>
    </section>
  `,
  styles: `
    .outcome { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; max-width: 28rem; }
    h2 { margin: 0 0 .25rem; font-size: 1.1rem; }
    h2:focus { outline: none; }
    p { margin: 0 0 .75rem; }
  `,
})
export class OrderRejected {
  readonly reason = input.required<RejectionReason>();
  readonly back = output<void>();
  protected readonly reasonText = REASON_TEXT;
}
