import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { Routes } from '@angular/router';
import { forwardLabScenario } from '@lab/finance-data-access';
import { TicketPage } from './ticket-page';

/**
 * Level 3 — Banking product, exposed to the Finance shell as `./routes`.
 * The product owns its backend wiring: its HTTP client is provided here, so the
 * hosts know nothing about banking's API. Calls go to /api/finance (finance-bff).
 */
export const routes: Routes = [
  {
    path: '',
    providers: [provideHttpClient(withFetch(), withInterceptors([forwardLabScenario]))],
    children: [{ path: '', component: TicketPage, title: 'Banking · Angular Lab' }],
  },
];
