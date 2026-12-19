import { makeEnvironmentProviders, EnvironmentProviders } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { FinanceSession, financeXsrf, provideFinanceXsrfToken } from './session';

/**
 * The finance session for a subtree of routes: its own HttpClient (with finance's CSRF names) and
 * one FinanceSession. For the industry shell's routes, and for banking when it runs on its own.
 */
export function provideFinanceSession(): EnvironmentProviders {
  return makeEnvironmentProviders([provideHttpClient(withFetch(), financeXsrf), provideFinanceXsrfToken(), FinanceSession]);
}
