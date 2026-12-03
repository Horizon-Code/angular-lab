import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, InjectionToken } from '@angular/core';
import { throwError, timeout } from 'rxjs';
import { FINANCE_API } from './contract';

/** BR-12 (spec banking-review-server-preview): no answer within 15 s is a network failure. */
export const FINANCE_REQUEST_TIMEOUT_MS = 15_000;

/** How long a finance API call may stay unanswered. Always 15 s in the product; tests shorten it to avoid waiting. */
export const FINANCE_REQUEST_TIMEOUT = new InjectionToken<number>('FINANCE_REQUEST_TIMEOUT', {
  providedIn: 'root',
  factory: () => FINANCE_REQUEST_TIMEOUT_MS,
});

/**
 * Gives up on a finance API call that has not answered within
 * `FINANCE_REQUEST_TIMEOUT` and fails it like a network failure (status 0), so
 * every view shows its error with Try again. Unsubscribing cancels the request.
 * Retrying a confirmation is safe: the server confirms a preview id at most
 * once (BR-2).
 */
export const financeRequestTimeout: HttpInterceptorFn = (req, next) => {
  if (!new URL(req.url, 'http://lab.local').pathname.startsWith(FINANCE_API)) {
    return next(req);
  }
  const ms = inject(FINANCE_REQUEST_TIMEOUT);
  // `each`, not `first`: HttpClient emits a "sent" event at once, then the response.
  // The clock therefore runs from sending the request to the server's answer.
  return next(req).pipe(
    timeout({
      each: ms,
      with: () => throwError(() => new HttpErrorResponse({ status: 0, statusText: 'Timeout', url: req.urlWithParams })),
    }),
  );
};
