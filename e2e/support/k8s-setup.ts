import { chromium, request, type FullConfig } from '@playwright/test';
import { ANA_STATE, DEMO_USERS, signInAtProvider } from './sign-in';

/**
 * Global setup of the Kubernetes smoke (playwright.k8s.config.ts): the stack runs in a kind
 * cluster behind its single entry (edge nginx, port-forwarded to the base URL). Unlike the full
 * suite it needs no fault injection: it only signs in as ana through the in-cluster Keycloak
 * (served under /auth) and saves the browser state the smoke starts from.
 */
export default async function k8sSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:4200';
  const api = await request.newContext({ baseURL });
  try {
    const health = await api.get('/api/finance/health').catch(() => null);
    if (!health?.ok()) {
      throw new Error(`finance-bff is not reachable through ${baseURL}/api/finance: is the edge port-forwarded?`);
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
  } finally {
    await browser.close();
  }
}
