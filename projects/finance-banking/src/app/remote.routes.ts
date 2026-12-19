import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { Routes } from '@angular/router';
import { FinanceApi, financeRequestTimeout, forwardLabScenario } from '@lab/finance-data-access';
import { financeSessionExpired, financeXsrf, provideFinanceXsrfToken } from '@lab/finance-security';
import { OrderFlow } from './order-flow';
import { orderRoutes } from './order.routes';

/**
 * Level 3 — Banking product, exposed to the Finance shell as `./routes`.
 * The product owns its backend wiring: its HTTP client is provided here, so the
 * hosts know nothing about banking's API. Calls go to /api/finance (finance-bff)
 * and give up after 15 s (BR-12); changes carry finance's CSRF token, and a 401
 * (session over) sends the user to sign in and back (phase 5). `FinanceApi` is provided HERE, next to that
 * client: a root-provided service would get the host's HttpClient and skip both
 * interceptors. `OrderFlow` is the product's in-memory state for the visit;
 * nothing is shared with the hosts.
 */
export const routes: Routes = [
  {
    path: '',
    providers: [
      provideHttpClient(withFetch(), financeXsrf, withInterceptors([forwardLabScenario, financeRequestTimeout, financeSessionExpired])),
      provideFinanceXsrfToken(),
      FinanceApi,
      OrderFlow,
    ],
    children: orderRoutes,
  },
];
