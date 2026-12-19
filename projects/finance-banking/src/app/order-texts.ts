import type { Order, OrderDraftRequest, PlacedOrderStatus, RejectionReason } from '@lab/finance-data-access';
import type { PriceIssue, QuantityIssue } from '@lab/finance-domain';
import type { OrderStep } from '@lab/finance-domain';

/** Exact texts of spec banking-review-server-preview ("Reason texts"). */
export const REASON_TEXT: Readonly<Record<RejectionReason, string>> = {
  'insufficient-funds': "You don't have enough buying power for this order.",
  'market-closed': 'The market for this instrument is closed. You can place the order when it opens.',
  'invalid-price': 'The bank did not accept the price of this order. Check the limit or stop price.',
  'position-exceeded': 'You are trying to sell more than you can sell from this position.',
  'price-changed': 'The price has changed since you reviewed this order. Review it again to see the new total.',
};

export const SIDE_TEXT: Readonly<Record<OrderDraftRequest['side'], string>> = { buy: 'Buy', sell: 'Sell' };
export const TYPE_TEXT: Readonly<Record<OrderDraftRequest['type'], string>> = { market: 'Market', limit: 'Limit', stop: 'Stop' };
export const STATUS_TEXT: Readonly<Record<'open' | 'executed', string>> = { open: 'Open', executed: 'Executed' };
export const STEP_TEXT: Readonly<Record<OrderStep, string>> = { order: 'Order', review: 'Review', documents: 'Documents', confirmation: 'Confirmation' };

// ── Spec banking-orders ("States"): exact texts of the order list, detail, modify and cancel. ──

/** Status texts (BO-17: always text, never colour only). */
export const ORDER_STATUS_TEXT: Readonly<Record<PlacedOrderStatus, string>> = {
  open: 'Open',
  'partially-executed': 'Partly executed',
  executed: 'Executed',
  cancelled: 'Cancelled',
};

/** Client checks on the modify form (BO-5). */
export const AMENDMENT_ISSUE_TEXT: Readonly<Record<QuantityIssue | PriceIssue | 'nothing-changed', string>> = {
  'quantity-not-positive': 'Enter a quantity greater than zero.',
  'quantity-not-whole': 'Quantity must be a whole number of shares.',
  'price-required': 'Enter a price for this order type.',
  'price-not-positive': 'The price must be greater than zero.',
  'nothing-changed': "You haven't changed anything yet.",
};

export const ORDERS_TEXT = {
  // Order list
  listHeading: 'Your orders',
  listLoading: 'Loading your orders…',
  listError: "We couldn't load your orders.",
  listEmpty: 'You have no orders yet.',
  // Order detail
  detailLoading: 'Loading this order…',
  detailError: "We couldn't load this order.",
  notFound: "We couldn't find this order.",
  // Modify
  partlyPriceHint: "The price of a partly executed order can't be changed.",
  saving: 'Saving your change…',
  saveError: "We couldn't confirm whether your change was saved.",
  rejectedHeading: 'The bank did not accept this change',
  unchanged: 'Your order is unchanged.',
  invalid: "The bank couldn't process this change. Check the quantity and price.",
  // Cancel
  cancelHeading: 'Cancel this order?',
  cancelling: 'Cancelling your order…',
  cancelError: "We couldn't confirm whether your order was cancelled.",
  // Messages after a change
  modified: 'Your order has been modified.',
  cancelled: 'Your order has been cancelled.',
  changedElsewhere: 'This order changed since you last saw it. Check it and try again if you still want to.',
  notChangeable: "We couldn't make this change because the order is no longer open.",
} as const;

/** The detail's status note ("Status notes on the detail"); none for an open order. */
export function statusNote(order: Order): string | null {
  switch (order.status) {
    case 'open':
      return null;
    case 'partially-executed':
      return `Part of this order has executed. You can change or cancel only the remaining ${order.remainingQuantity}.`;
    case 'executed':
      return 'This order has been fully executed. It can no longer be modified or cancelled.';
    case 'cancelled':
      return order.executedQuantity > 0
        ? `This order was cancelled after ${order.executedQuantity} of ${order.quantity} had executed. What executed stays executed.`
        : 'This order was cancelled before anything executed.';
  }
}

/** What the cancel confirmation says will be cancelled and what stays executed (BO-9). */
export function cancelSummary(order: Order): string {
  const side = SIDE_TEXT[order.side];
  return order.executedQuantity > 0
    ? `${side} ${order.instrumentName}. ${order.executedQuantity} of ${order.quantity} have already executed and stay executed. The remaining ${order.remainingQuantity} will be cancelled.`
    : `${side} ${order.quantity} ${order.instrumentName}. Nothing has executed yet, so the whole order will be cancelled.`;
}

/** "{executed} of {quantity}". */
export function executedOf(order: Order): string {
  return `${order.executedQuantity} of ${order.quantity}`;
}

/** The price row or field of a limit or stop order. */
export function priceLabel(type: Order['type']): string {
  return type === 'stop' ? 'Stop price' : 'Limit price';
}

/** Dates as the spec shows them: `19 Dec 2026, 22:18` in the browser's time zone (DatePipe format). */
export const DATE_FORMAT = 'd MMM y, HH:mm';
