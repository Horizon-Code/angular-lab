import { TestBed } from '@angular/core/testing';
import { bankingFeatures, DEFAULT_FEATURES, forgetBankingFeatures, ordersListEnabled, parseFeatures } from './features';

/** Plan phase 9: a feature can ship hidden and be switched on at run time, without a new image. */
describe('banking feature flags', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    forgetBankingFeatures();
  });

  it('reads the flags, and keeps the shipped default for anything missing or malformed', () => {
    expect(parseFeatures({ ordersList: false })).toEqual({ ordersList: false });
    expect(parseFeatures({ ordersList: 'no' })).toEqual(DEFAULT_FEATURES);
    expect(parseFeatures(undefined)).toEqual(DEFAULT_FEATURES);
  });

  it('an unreadable file means the defaults shipped with the product', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await bankingFeatures()).toEqual(DEFAULT_FEATURES);
  });

  it('a hidden order list has no routes; switched on, it has', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ordersList": false}'));
    expect(await TestBed.runInInjectionContext(() => ordersListEnabled({}, [], {} as never))).toBe(false);

    forgetBankingFeatures(); // a new page load after the ConfigMap changed
    fetch.mockResolvedValue(new Response('{"ordersList": true}'));
    expect(await TestBed.runInInjectionContext(() => ordersListEnabled({}, [], {} as never))).toBe(true);
    expect(fetch.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });
});
