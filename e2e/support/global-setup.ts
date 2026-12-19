import { chromium, request, type FullConfig } from '@playwright/test';
import { ANA_STATE, DEMO_USERS, signInAtProvider } from './sign-in';

/**
 * Fails fast, with a clear message, when the stack the suite needs is not up:
 * the app on :4200 proxying /api/finance to finance-bff, with the `faults`
 * profile on (otherwise every unhappy-path test would fail for the wrong reason)
 * and Keycloak answering. Then signs in once as ana through the real sign-in
 * (finance-shell → finance-bff → Keycloak → back) and saves the browser state
 * every test starts from (phase 5: nothing in finance without a session).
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
    const shell = await api.get('/finance/banking');
    if (!shell.ok()) {
      throw new Error(`The shell does not answer on ${baseURL}/finance/banking (status ${shell.status()}). Run npm start.`);
    }
  } finally {
    await api.dispose();
  }

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ baseURL });
    await page.goto('/finance/banking');
    await signInAtProvider(page, DEMO_USERS.ana);
    await page.waitForURL('**/finance/banking');
    await page.getByText(`Signed in as ${DEMO_USERS.ana.name}`).waitFor();
    await page.context().storageState({ path: ANA_STATE });

    const empty = await page.request.get('/api/finance/instruments', { headers: { 'X-Lab-Scenario': 'empty' } });
    const instruments: unknown = await empty.json();
    if (!Array.isArray(instruments) || instruments.length !== 0) {
      throw new Error(
        "finance-bff ignores X-Lab-Scenario: its 'faults' profile is off. Restart it with FINANCE_PROFILES=faults (npm run stack:demo).",
      );
    }
  } finally {
    await browser.close();
  }
}
