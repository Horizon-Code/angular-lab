import { CanMatchFn } from '@angular/router';

/**
 * Feature flags of the banking product, read at run time from `features.json` served next to its
 * code. The file in the image holds the defaults; in Kubernetes a ConfigMap replaces it, so a
 * feature can ship hidden and be switched on later without a new image or a redeployment (plan,
 * phase 9). Read once per page load: a change reaches each user on their next visit.
 */
export interface BankingFeatures {
  /** The order list, detail, modify and cancel (spec banking-orders). */
  readonly ordersList: boolean;
}

/** What the product does when the file can't be read: the defaults shipped with it. */
export const DEFAULT_FEATURES: BankingFeatures = { ordersList: true };

export function parseFeatures(raw: unknown): BankingFeatures {
  const flags = (raw ?? {}) as Record<string, unknown>;
  return {
    ordersList: typeof flags['ordersList'] === 'boolean' ? flags['ordersList'] : DEFAULT_FEATURES.ordersList,
  };
}

let loaded: Promise<BankingFeatures> | undefined;

export function bankingFeatures(): Promise<BankingFeatures> {
  // A file that never answers must not hold the order routes forever: after 5 s, the defaults.
  loaded ??= fetch(new URL('./features.json', import.meta.url), { cache: 'no-store', signal: AbortSignal.timeout(5_000) })
    .then((response) => (response.ok ? response.json() : undefined))
    .then(parseFeatures, () => DEFAULT_FEATURES);
  return loaded;
}

/** Tests only. */
export function forgetBankingFeatures(): void {
  loaded = undefined;
}

/** A hidden feature has no routes: its URLs fall through as if it did not exist. */
export const ordersListEnabled: CanMatchFn = () => bankingFeatures().then((f) => f.ordersList);
