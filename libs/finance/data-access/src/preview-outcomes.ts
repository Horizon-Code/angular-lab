import type { OrderDraftRequest, PlaceOrderResponse, Preview, PreviewResponse, Problem, RejectionReason } from './contract';

/**
 * What the server's answers about a stored preview mean for the client
 * (spec banking-review-server-preview, "Answer to reading the preview" and the
 * status code choices). Pure: no Angular, so it is unit-tested on its own.
 * The server decides every outcome; this only reads its answer.
 */
export type OrderStatus = 'open' | 'executed';

/** Outcomes a request about an existing preview id can end in, besides success. */
export type PreviewProblem =
  | { readonly kind: 'not-found' }
  | { readonly kind: 'expired'; readonly draft?: OrderDraftRequest }
  | { readonly kind: 'already-placed'; readonly orderId: string; readonly orderStatus: OrderStatus }
  | { readonly kind: 'rejected'; readonly reason: RejectionReason; readonly draft?: OrderDraftRequest }
  /** Server error, network failure, timeout, or an answer the app cannot act on: show an error with Try again. */
  | { readonly kind: 'failed' };

/** Reading a preview by id (`GET /orders/previews/{previewId}`). */
export type PreviewRead = { readonly kind: 'ready'; readonly preview: Preview } | PreviewProblem;

/** Creating a preview (`POST /orders/previews`). */
export type PreviewCreation =
  | { readonly kind: 'created'; readonly previewId: string }
  | { readonly kind: 'rejected'; readonly reason: RejectionReason }
  | { readonly kind: 'failed' };

/** Confirming a preview (`POST /orders`). */
export type Confirmation = { readonly kind: 'placed'; readonly orderId: string; readonly orderStatus: OrderStatus } | PreviewProblem;

/** Discarding the pending preview (`DELETE /orders/previews/{previewId}`). */
export type Discard = { readonly kind: 'discarded' } | { readonly kind: 'failed' };

function isProblem(body: unknown): body is Partial<Problem> {
  return typeof body === 'object' && body !== null;
}

/**
 * Reads an error answer about a preview id. Status 0 is a network failure or a
 * timeout (BR-12). 400 (malformed id) and 404 read the same: "not found" (BR-3).
 */
export function previewProblem(status: number, body: unknown): PreviewProblem {
  const problem = isProblem(body) ? body : {};
  switch (status) {
    case 400:
    case 404:
      return { kind: 'not-found' };
    case 410:
      return { kind: 'expired', draft: problem.draft };
    case 409:
      if (problem.orderId && problem.orderStatus) {
        return { kind: 'already-placed', orderId: problem.orderId, orderStatus: problem.orderStatus };
      }
      if (problem.reason) {
        return { kind: 'rejected', reason: problem.reason, draft: problem.draft };
      }
      return { kind: 'failed' };
    default:
      return { kind: 'failed' };
  }
}

export function previewCreated(response: PreviewResponse): PreviewCreation {
  return response.outcome === 'ok' ? { kind: 'created', previewId: response.previewId } : { kind: 'rejected', reason: response.reason };
}

/**
 * A 400 on creation (invalid draft) cannot be fixed by retrying, but the ticket
 * already blocked every issue it knows; the spec's creation error (Try again +
 * Back to ticket) is the honest answer for it and for every other failure.
 */
export function previewCreationFailed(): PreviewCreation {
  return { kind: 'failed' };
}

/** A 200 answer to a confirmation. A confirm-time rejection keeps the draft the client reviewed. */
export function confirmed(response: PlaceOrderResponse, draft: OrderDraftRequest): Confirmation {
  return response.outcome === 'accepted'
    ? { kind: 'placed', orderId: response.orderId, orderStatus: response.status }
    : { kind: 'rejected', reason: response.reason, draft };
}

/**
 * An error answer to a confirmation. A 400 here means the request was malformed
 * (e.g. consent missing); the UI never sends it, so it reads as a failure.
 * A 409/410 without a draft in the body falls back to the reviewed draft.
 */
export function confirmationProblem(status: number, body: unknown, draft: OrderDraftRequest): Confirmation {
  if (status === 400) return { kind: 'failed' };
  const problem = previewProblem(status, body);
  if (problem.kind === 'expired' || problem.kind === 'rejected') {
    return { ...problem, draft: problem.draft ?? draft };
  }
  return problem;
}

/** 204 (deleted or already expired), 404 (gone) and 409 (already confirmed) all mean nothing is pending any more. */
export function discardProblem(status: number): Discard {
  return status === 404 || status === 409 ? { kind: 'discarded' } : { kind: 'failed' };
}
