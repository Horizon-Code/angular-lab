import { fetchHostManifest, type HostManifest } from '@lab/shared-ui';

let manifest: Promise<HostManifest> | undefined;

/**
 * This industry's products, from `finance.manifest.json`, served by this micro-frontend:
 * `import.meta.url` points at this micro's own origin even when it runs inside the root shell,
 * so the manifest always comes from here. Read once per page; never rejects.
 */
export function financeProducts(): Promise<HostManifest> {
  manifest ??= fetchHostManifest(new URL('/finance.manifest.json', import.meta.url));
  return manifest;
}

/** Tests only: read the manifest again on the next call. */
export function forgetFinanceProducts(): void {
  manifest = undefined;
}
