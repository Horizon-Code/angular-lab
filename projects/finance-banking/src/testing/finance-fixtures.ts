import type { CashAccount, Instrument, RateTable } from '@lab/finance-data-access';

/**
 * Test data in the shape of the real API (same values as the server's demo data).
 * Tests answer HTTP calls with these through Angular's HttpTestingController.
 */
export const INSTRUMENTS: Instrument[] = [
  { symbol: 'VWCE', name: 'Global equity ETF (EUR)', price: 128.4, currency: 'EUR', tickSize: 0.02, held: 12 },
  { symbol: 'ACME', name: 'Acme Corp (USD)', price: 212.35, currency: 'USD', tickSize: 0.01, held: 0 },
  { symbol: 'BRIT', name: 'British Utilities (London, quoted in pence)', price: 1245, currency: 'GBp', tickSize: 0.5, held: 40 },
];
export const RATES: RateTable = { 'USD->EUR': 0.92, 'GBP->EUR': 1.17 };
export const CASH_ACCOUNT: CashAccount = { id: 'cash-eur-1', name: 'Everyday account (EUR)', available: { amount: 5000, currency: 'EUR' } };
