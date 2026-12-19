import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { DOCUMENT, inject } from '@angular/core';
import { CanActivateFn } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { FINANCE_NAVIGATE, FINANCE_SESSION_API, FinanceSession, financeSignInUrl } from './session';

/**
 * Nothing in finance without a session: an anonymous user is sent to sign in and comes back to the
 * same URL. If the check itself fails, the pages load and show their own error with Try again.
 */
export const requireFinanceSession: CanActivateFn = async (_route, state) => {
  const session = inject(FinanceSession);
  const result = await session.load();
  if (result.status === 'signed-out') {
    session.signIn(state.url);
    return false;
  }
  return true;
};

/**
 * The session ended while the user was on a page (idle timeout, absolute limit, signed out at the
 * provider): a 401 from the finance API sends them to sign in and back to where they were.
 */
export const financeSessionExpired: HttpInterceptorFn = (req, next) => {
  const navigate = inject(FINANCE_NAVIGATE);
  const location = inject(DOCUMENT).location;
  return next(req).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && new URL(req.url, 'http://lab.local').pathname.startsWith(FINANCE_SESSION_API)) {
        navigate(financeSignInUrl(location.pathname + location.search + location.hash));
      }
      return throwError(() => error);
    }),
  );
};
