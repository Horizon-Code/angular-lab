import { expect, type Page } from '@playwright/test';

/** Demo users of the local/CI Keycloak realm (infra/keycloak/lab-realm.json). Not secrets. */
export const DEMO_USERS = {
  ana: { username: 'ana', password: 'ana-demo', name: 'Ana Demo' },
  ben: { username: 'ben', password: 'ben-demo', name: 'Ben Demo' },
} as const;

/** Where the suite keeps ana's signed-in browser state (git-ignored, under dist/). */
export const ANA_STATE = 'dist/e2e/.auth/ana.json';

/** Fills Keycloak's sign-in form (the page the app redirected to) and waits to be back in the app. */
export async function signInAtProvider(page: Page, user: { username: string; password: string }): Promise<void> {
  // Keycloak's own address in compose (localhost:8180), or under /auth behind the single entry (Kubernetes).
  await expect(page).toHaveURL(/\/realms\/lab\/protocol\/openid-connect\/auth\b/);
  await page.locator('#username').fill(user.username);
  await page.locator('#password').fill(user.password);
  await page.locator('#kc-login').click();
  await page.waitForURL((url) => url.port === '4200');
}
