import { Routes } from '@angular/router';
import { provideFinanceSession, requireFinanceSession } from '@lab/finance-security';
import { routesFromManifest } from '@lab/shared-ui';
import { FinanceHome } from './finance-home';
import { FinanceLayout } from './finance-layout';
import { financeProducts } from './product-manifest';

/**
 * Level 2 — Finance industry. Exposed to the root shell as `./routes`, and at
 * the same time a host for the finance products (level 3). Which products exist,
 * where they are deployed and the route and menu entry of each come from this
 * micro's own manifest (public/finance.manifest.json), not from code and not from
 * the root shell's manifest: adding a product is a manifest change.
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
      { path: '', pathMatch: 'full', component: FinanceHome, title: 'Finance · Angular Lab' },
      // One lazy route per deployed product, read from the manifest when finance is first opened.
      { path: '', loadChildren: () => financeProducts().then((manifest) => routesFromManifest(manifest, { registerEntries: true, area: 'Finance products' })) },
    ],
  },
];
