import { Routes } from '@angular/router';
import { type HostManifest, routesFromManifest } from '@lab/shared-ui';
import { Home } from './home';

/**
 * Level 1 — root shell. One route per industry, built from public/federation.manifest.json:
 * the root shell owns the first URL segment and knows no industry by name. Adding an industry
 * is a manifest change and a new deployment of that industry, never a change here.
 */
export function routes(manifest: HostManifest): Routes {
  return [
    { path: '', component: Home, title: 'Angular Lab' },
    ...routesFromManifest(manifest, { registerEntries: false }),
    { path: '**', redirectTo: '' },
  ];
}
