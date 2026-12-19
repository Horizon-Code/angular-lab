import { DatePipe } from '@angular/common';
import { Component, ElementRef, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectOrders } from '@lab/finance-data-access';
import { LabButton } from '@lab/shared-ui';
import { focusOnChange } from './focus-on-change';
import { MoneyPipe } from './money.pipe';
import { DATE_FORMAT, ORDER_STATUS_TEXT, ORDERS_TEXT, SIDE_TEXT, TYPE_TEXT } from './order-texts';

/**
 * The client's placed orders (spec banking-orders, T-15). Read from the server
 * on every entry and on Refresh (BO-1, BO-14); never cached, stored or polled.
 * An empty list is the empty state; a failure is an error with Try again, never
 * "no orders" (BO-2).
 */
@Component({
  selector: 'banking-orders-page',
  imports: [DatePipe, LabButton, MoneyPipe, RouterLink],
  template: `
    <h1 #heading tabindex="-1">{{ text.listHeading }}</h1>
    <div class="toolbar">
      <a routerLink="..">Buy or sell</a>
      <button labButton type="button" (click)="refresh()">Refresh</button>
    </div>
    @let state = orders.state();
    @switch (state.status) {
      @case ('loading') {
        <p class="state" role="status">{{ text.listLoading }}</p>
      }
      @case ('error') {
        <section class="card" role="alert">
          <p data-focus tabindex="-1">{{ text.listError }}</p>
          <button labButton type="button" (click)="refresh()">Try again</button>
        </section>
      }
      @case ('empty') {
        <p class="state">{{ text.listEmpty }}</p>
      }
      @case ('ready') {
        <ul class="orders">
          @for (o of state.orders; track o.orderId) {
            <li>
              <a class="entry" [routerLink]="[o.orderId]">
                <span class="title">{{ sideText[o.side] }} {{ o.instrumentName }} ({{ o.symbol }})</span>
                <span>{{ typeText[o.type] }} · {{ o.executedQuantity }} of {{ o.quantity }} executed</span>
                <span class="status">{{ statusText[o.status] }}</span>
                <span>Estimated total {{ o.estimatedTotal | money }}</span>
                <span>Placed {{ o.createdAt | date: dateFormat }}</span>
                <span>Reference: {{ o.orderId }}</span>
              </a>
            </li>
          }
        </ul>
      }
    }
  `,
  styles: `
    h1 { margin: 0 0 .5rem; }
    [data-focus]:focus, h1:focus { outline: none; }
    .toolbar { display: flex; gap: 1rem; align-items: center; margin-bottom: 1rem; }
    .state { color: var(--lab-muted); max-width: 28rem; }
    .card { border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; max-width: 28rem; background: var(--lab-surface); }
    .card p { margin: 0 0 .75rem; }
    .orders { list-style: none; margin: 0; padding: 0; display: grid; gap: .75rem; max-width: 32rem; }
    .entry {
      display: grid; gap: .15rem; padding: .85rem 1rem; border: 1px solid var(--lab-border); border-radius: 12px;
      background: var(--lab-surface); color: inherit; text-decoration: none;
    }
    .entry:hover { border-color: currentColor; }
    .entry:focus-visible, a:focus-visible { outline: 2px solid var(--lab-focus, #0f6e56); outline-offset: 2px; }
    .title, .status { font-weight: 600; }
  `,
})
export class OrdersPage {
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected readonly text = ORDERS_TEXT;
  protected readonly sideText = SIDE_TEXT;
  protected readonly typeText = TYPE_TEXT;
  protected readonly statusText = ORDER_STATUS_TEXT;
  protected readonly dateFormat = DATE_FORMAT;

  protected readonly orders = injectOrders();

  constructor() {
    focusOnChange(() => this.orders.state().status);
  }

  /** BO-1: Refresh and Try again read the list from the server again. Try again disappears: keep focus on the heading. */
  protected refresh(): void {
    if (this.orders.state().status === 'error') this.heading().nativeElement.focus();
    this.orders.reload();
  }
}
