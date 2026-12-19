import { InjectionToken } from '@angular/core';
import { Routes } from '@angular/router';
import { loadRemoteRoutes } from './load-remote-routes';
import { availableRemotes, HostManifest } from './remote-manifest';

/** The manifest of the host this code runs in. */
export const HOST_MANIFEST = new InjectionToken<HostManifest>('HOST_MANIFEST');

export interface RoutesFromManifestOptions {
  /**
   * True for a nested host (industry shell): its products are not in the bootstrapped app's
   * manifest, so each route registers its remote's entry with the one federation runtime.
   */
  readonly registerEntries: boolean;
}

/**
 * One lazy route per deployed remote, at its path, titled with its label. Routes and menu come
 * from the same manifest, so they cannot drift apart. Fail-soft loading as usual.
 */
export function routesFromManifest(manifest: HostManifest, options: RoutesFromManifestOptions): Routes {
  return availableRemotes(manifest).map((remote) => ({
    path: remote.path,
    title: `${remote.label} · Angular Lab`,
    loadChildren: () =>
      loadRemoteRoutes({
        remoteName: remote.name,
        area: remote.label,
        remoteEntry: options.registerEntries ? async () => remote.entry : undefined,
      }),
  }));
}
