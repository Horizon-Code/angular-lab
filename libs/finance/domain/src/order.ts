export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop';

export interface OrderDraft {
  readonly side: OrderSide;
  readonly type: OrderType;
  readonly quantity: number;
  /** Required for limit and stop orders, in the instrument's quote currency. */
  readonly price?: number;
  /** Minimum price increment of the instrument. */
  readonly tickSize: number;
  /** For sell orders: held quantity minus quantity already in open sell orders. */
  readonly availablePosition?: number;
}

export type OrderIssue =
  | 'quantity-not-positive'
  | 'quantity-not-whole'
  | 'price-required'
  | 'price-not-positive'
  | 'price-off-tick'
  | 'position-exceeded';

/**
 * Client-side validation of an order draft. These rules can be enforced on the
 * client because it has all the data; the backend still has the final word.
 */
export function validateOrder(draft: OrderDraft): readonly OrderIssue[] {
  const issues: OrderIssue[] = [];

  const quantity = quantityIssue(draft.quantity);
  if (quantity) issues.push(quantity);

  if (draft.type !== 'market') {
    const price = priceIssue(draft.price);
    if (price) {
      issues.push(price);
    } else if (draft.price !== undefined && !isOnTick(draft.price, draft.tickSize)) {
      issues.push('price-off-tick');
    }
  }

  if (draft.side === 'sell' && draft.availablePosition !== undefined && draft.quantity > draft.availablePosition) {
    issues.push('position-exceeded');
  }

  return issues;
}

/** The quantity rule: a whole number of shares greater than zero. A missing quantity is not greater than zero. */
export function quantityIssue(quantity: number | null | undefined): 'quantity-not-positive' | 'quantity-not-whole' | null {
  if (quantity === null || quantity === undefined || !(quantity > 0)) return 'quantity-not-positive';
  if (!Number.isInteger(quantity)) return 'quantity-not-whole';
  return null;
}

/** The price rule of limit and stop orders (tick size apart): present and greater than zero. */
export function priceIssue(price: number | null | undefined): 'price-required' | 'price-not-positive' | null {
  if (price === null || price === undefined) return 'price-required';
  if (!(price > 0)) return 'price-not-positive';
  return null;
}

function isOnTick(price: number, tickSize: number): boolean {
  const steps = price / tickSize;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}
