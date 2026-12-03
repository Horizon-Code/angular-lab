import { request, type FullConfig } from '@playwright/test';

/**
 * Fails fast, with a clear message, when the stack the suite needs is not up:
 * the app on :4200 proxying /api/finance to finance-bff, with the `faults`
 * profile on (otherwise every unhappy-path test would fail for the wrong reason).
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:4200';
  const api = await request.newContext({ baseURL });
  try {
    const health = await api.get('/api/finance/health').catch(() => null);
    if (!health?.ok()) {
      throw new Error(
        `finance-bff is not reachable through ${baseURL}/api/finance. Start the stack first:\n` +
          '  FINANCE_PROFILES=faults docker compose up -d --build --wait\n  npm start',
      );
    }
    const empty = await api.get('/api/finance/instruments', { headers: { 'X-Lab-Scenario': 'empty' } });
    const instruments: unknown = await empty.json();
    if (!Array.isArray(instruments) || instruments.length !== 0) {
      throw new Error(
        "finance-bff ignores X-Lab-Scenario: its 'faults' profile is off. Restart it with FINANCE_PROFILES=faults (npm run stack:demo).",
      );
    }
    const shell = await api.get('/finance/banking');
    if (!shell.ok()) {
      throw new Error(`The shell does not answer on ${baseURL}/finance/banking (status ${shell.status()}). Run npm start.`);
    }
  } finally {
    await api.dispose();
  }
}
