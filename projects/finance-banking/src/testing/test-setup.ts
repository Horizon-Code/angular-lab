import { forgetBankingFeatures } from '../app/features';

/**
 * Unit tests never read features.json over the network: jsdom's fetch of a file:// URL may fail
 * or hang, and the order routes wait for the flags. Every test starts with the flags the product
 * ships (and a fresh read); a test that needs other flags stubs fetch itself.
 */
const realFetch = globalThis.fetch;

beforeEach(() => {
  forgetBankingFeatures();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).endsWith('/features.json')
      ? new Response(JSON.stringify({ ordersList: true }))
      : realFetch(input, init)) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  forgetBankingFeatures();
});
