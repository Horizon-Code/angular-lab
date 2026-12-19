import { Routes } from '@angular/router';
import { provideFinanceSession, requireFinanceSession } from '@lab/finance-security';
import { loadRemoteRoutes } from '@lab/shared-ui';
import { FinanceHome } from './finance-home';
import { FinanceLayout } from './finance-layout';
import { resolveProductEntry } from './product-manifest';

/**
 * Level 2 — Finance industry. Exposed to the root shell as `./routes`, and at
 * the same time a host for the finance products (level 3). Product URLs come
 * from this micro's own manifest, not from the root shell's.
 *
 * The finance session lives HERE (plan, phase 5): each industry has its own sign-in and
 * session, so the root shell knows nothing about it. Nothing in finance is shown without
 * a session; an anonymous user is sent to sign in and comes back to the same URL.
 */
export const routes: Routes = [
  {
    path: '',
    component: FinanceLayout,
    providers: [provideFinanceSession()],
    canActivate: [requireFinanceSession],
    children: [
      { path: '', component: FinanceHome, title: 'Finance · Angular Lab' },
      {
        path: 'banking',
        title: 'Banking · Angular Lab',
        loadChildren: () =>
          loadRemoteRoutes({
            remoteName: 'finance-banking',
            area: 'Banking',
            remoteEntry: () => resolveProductEntry('finance-banking'),
          }),
      },
    ],
  },
];
