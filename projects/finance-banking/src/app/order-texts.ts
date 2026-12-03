import type { OrderDraftRequest, RejectionReason } from '@lab/finance-data-access';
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
