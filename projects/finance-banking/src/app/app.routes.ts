import { Routes } from '@angular/router';
import { provideFinanceSession, requireFinanceSession } from '@lab/finance-security';

/**
 * Standalone mode: the banking product runs on its own with the same routes it exposes.
 * Without finance-shell above it, banking resolves the finance session itself (plan, phase 5).
 */
export const routes: Routes = [
  {
    path: '',
    providers: [provideFinanceSession()],
    canActivate: [requireFinanceSession],
    loadChildren: () => import('./remote.routes').then((m) => m.routes),
  },
];
