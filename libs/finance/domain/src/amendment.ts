import { OrderType, priceIssue, quantityIssue } from './order';

/**
 * Modifying a placed order (spec banking-orders, BO-4 and BO-5; domain rule 5).
 * Pure: the server decides; these are only the checks the client can make
 * because it has the data (tick size, buying power, position and the bank's
 * own checks are left to the server).
 */

/** What the client may change, read from the order as the server returned it. */
export interface AmendableOrder {
  readonly type: OrderType;
  /** Total quantity of the order. */
  readonly quantity: number;
  readonly executedQuantity: number;
  /** What is still to execute, as the server says (the total for an open order). */
  readonly remainingQuantity: number;
  /** Limit or stop price, in the trading currency. Absent at market. */
  readonly price?: number;
}

/** The client's entries on the modify form. `null` is an empty field. */
export interface AmendmentEntries {
  /** The total quantity (open order) or the remaining quantity (partly executed order). */
  readonly quantity: number | null;
  /** The new price; read only when the price can be changed. */
  readonly price?: number | null;
}

/** The change to send: the new TOTAL quantity, and the price only when the client changed it. */
export interface Amendment {
  readonly quantity: number;
  readonly price?: number;
}

export type QuantityIssue = 'quantity-not-positive' | 'quantity-not-whole';
export type PriceIssue = 'price-required' | 'price-not-positive';

export type AmendmentCheck =
  | { readonly kind: 'ok'; readonly amendment: Amendment }
  | {
      readonly kind: 'blocked';
      readonly quantity: QuantityIssue | null;
      readonly price: PriceIssue | null;
      /** Every entry is valid, but none differs from the order. */
      readonly nothingChanged: boolean;
    };

/** Part of the order has executed: only the remaining quantity can change. */
export function isPartlyExecuted(order: AmendableOrder): boolean {
  return order.executedQuantity > 0;
}

/** BO-4: the price can change only on a limit or stop order with nothing executed yet. */
export function canChangePrice(order: AmendableOrder): boolean {
  return order.type !== 'market' && !isPartlyExecuted(order);
}

/** BO-4: what the client starts from — the total (open) or the server's remaining quantity (partly executed). */
export function editableQuantity(order: AmendableOrder): number {
  return isPartlyExecuted(order) ? order.remainingQuantity : order.quantity;
}

/**
 * BO-4 and BO-5: checks the entries and builds the change to send. The
 * quantity (or remaining quantity) must be a whole number greater than zero;
 * an editable price must be present and greater than zero; something must
 * actually change. The total sent is executed + remaining for a partly
 * executed order. The price is left out when it did not change.
 */
export function checkAmendment(order: AmendableOrder, entries: AmendmentEntries): AmendmentCheck {
  const priceEditable = canChangePrice(order);
  const quantity = quantityIssue(entries.quantity);
  const price = priceEditable ? priceIssue(entries.price) : null;
  if (quantity || price || entries.quantity === null) {
    return { kind: 'blocked', quantity, price, nothingChanged: false };
  }

  const total = isPartlyExecuted(order) ? order.executedQuantity + entries.quantity : entries.quantity;
  const newPrice = priceEditable && entries.price != null && entries.price !== order.price ? entries.price : undefined;
  if (total === order.quantity && newPrice === undefined) {
    return { kind: 'blocked', quantity: null, price: null, nothingChanged: true };
  }
  return { kind: 'ok', amendment: newPrice === undefined ? { quantity: total } : { quantity: total, price: newPrice } };
}
