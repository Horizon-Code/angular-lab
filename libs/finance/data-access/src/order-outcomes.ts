import type { Order, Problem, RejectionReason } from './contract';

/**
 * What the server's answers about a placed order mean for the client (spec
 * banking-orders, API contract, BO-6 – BO-13). Pure: no Angular, so it is
 * unit-tested on its own. The server decides every outcome; this only reads
 * its answer.
 */

/** Reading one order (`GET /orders/{orderId}`). */
export type OrderRead =
  | { readonly kind: 'ready'; readonly order: Order }
  /** BO-13: unknown, someone else's (404) or malformed (400) read the same. */
  | { readonly kind: 'not-found' }
  /** Server error, network failure, timeout: show an error with Try again. */
  | { readonly kind: 'failed' };

/** Answers to a modification or a cancellation. Every answer that carries an order replaces the one on screen (BO-6). */
export type OrderChange =
  /** 200: the change was applied. */
  | { readonly kind: 'changed'; readonly order: Order }
  /** 409 order-changed (BO-7): stale version; nothing changed. */
  | { readonly kind: 'order-changed'; readonly order: Order }
  /** 409 order-not-changeable (BO-7): executed or cancelled meanwhile. */
  | { readonly kind: 'not-changeable'; readonly order: Order }
  /** 422 amendment-rejected (BO-8): the bank refused; the order is unchanged (and is in the body when the server sends it). */
  | { readonly kind: 'rejected'; readonly reason: RejectionReason; readonly order?: Order }
  /** 400 on a modification: the server could not process it. */
  | { readonly kind: 'invalid' }
  /** 404: the order is not (or no longer) the client's. */
  | { readonly kind: 'not-found' }
  /** Server error, network failure, timeout, or an answer the app cannot act on (BO-11): Try again with the same request. */
  | { readonly kind: 'failed' };

/** A cancellation never answers 400 or 422 by contract. */
export type OrderCancellationOutcome = Exclude<OrderChange, { kind: 'rejected' } | { kind: 'invalid' }>;

const ORDER_CHANGED = '/problems/order-changed';
const ORDER_NOT_CHANGEABLE = '/problems/order-not-changeable';

function problemOf(body: unknown): Partial<Problem> {
  return typeof body === 'object' && body !== null ? (body as Partial<Problem>) : {};
}

/** Status 0 is a network failure or a timeout (BO-12). 400 (malformed reference) and 404 read the same (BO-13). */
export function orderReadProblem(status: number): OrderRead {
  return status === 400 || status === 404 ? { kind: 'not-found' } : { kind: 'failed' };
}

/** A 409 without the order or with an unknown type cannot be shown honestly: it reads as a failure to retry. */
function conflict(problem: Partial<Problem>): OrderChange {
  if (!problem.order) return { kind: 'failed' };
  switch (problem.type) {
    case ORDER_CHANGED:
      return { kind: 'order-changed', order: problem.order };
    case ORDER_NOT_CHANGEABLE:
      return { kind: 'not-changeable', order: problem.order };
    default:
      return { kind: 'failed' };
  }
}

/** An error answer to `PATCH /orders/{orderId}`. */
export function modificationProblem(status: number, body: unknown): OrderChange {
  const problem = problemOf(body);
  switch (status) {
    case 400:
      return { kind: 'invalid' };
    case 404:
      return { kind: 'not-found' };
    case 409:
      return conflict(problem);
    case 422:
      if (!problem.reason) return { kind: 'failed' };
      return problem.order ? { kind: 'rejected', reason: problem.reason, order: problem.order } : { kind: 'rejected', reason: problem.reason };
    default:
      return { kind: 'failed' };
  }
}

/** An error answer to `POST /orders/{orderId}/cancellation`. */
export function cancellationProblem(status: number, body: unknown): OrderCancellationOutcome {
  switch (status) {
    case 404:
      return { kind: 'not-found' };
    case 409: {
      const outcome = conflict(problemOf(body));
      return outcome.kind === 'order-changed' || outcome.kind === 'not-changeable' ? outcome : { kind: 'failed' };
    }
    default:
      return { kind: 'failed' };
  }
}
