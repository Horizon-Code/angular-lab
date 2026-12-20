import { fetchHostManifest, type HostManifest } from '@lab/shared-ui';

let manifest: Promise<HostManifest> | undefined;

/**
 * This industry's products, from `finance.manifest.json`, served by this micro-frontend next to
 * its own code: resolved relative to `import.meta.url`, so it is found wherever finance-shell is
 * deployed — its own origin in development (localhost:4201), or a path behind a single entry in
 * Kubernetes (/remotes/finance-shell/). Read once per page; never rejects.
 */
export function financeProducts(): Promise<HostManifest> {
  manifest ??= fetchHostManifest(new URL('./finance.manifest.json', import.meta.url));
  return manifest;
}

/** Tests only: read the manifest again on the next call. */
export function forgetFinanceProducts(): void {
  manifest = undefined;
}
