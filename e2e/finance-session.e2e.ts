import { expect, test } from '@playwright/test';
import { DEMO_USERS, signInAtProvider } from './support/sign-in';

/**
 * Plan phase 5, end to end against the real stack (finance-bff + Keycloak): the finance session
 * belongs to finance-shell, nothing in finance is shown without it, sign-in comes back to the
 * same URL, and signing out (here or in another tab) ends it. These tests start from a clean
 * browser and sign in as ben, so they never end the session the rest of the suite uses (ana).
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('without a session, finance sends you to sign in and back to the same page', async ({ page }) => {
  await page.goto('/finance/banking?scenario=accepted');
  await signInAtProvider(page, DEMO_USERS.ben);

  await expect(page).toHaveURL('/finance/banking?scenario=accepted');
  await expect(page.getByText(`Signed in as ${DEMO_USERS.ben.name}`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Buy or sell' })).toBeVisible();
});

test('the root shell knows nothing about the finance session', async ({ page }) => {
  const sessionCalls: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/finance')) sessionCalls.push(r.url());
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  expect(sessionCalls).toEqual([]);
  await expect(page).toHaveURL('/');
});

test('signing out ends the session here and at the provider', async ({ page }) => {
  await page.goto('/finance/banking');
  await signInAtProvider(page, DEMO_USERS.ben);
  await expect(page.getByText(`Signed in as ${DEMO_USERS.ben.name}`)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('http://localhost:4200/');

  // The finance API no longer knows the user…
  const session = await page.request.get('/api/finance/session');
  expect(await session.json()).toEqual({ authenticated: false });
  // …and neither does the provider: finance asks for the password again.
  await page.goto('/finance/banking');
  await expect(page).toHaveURL(/localhost:8180\/realms\/lab\/protocol\/openid-connect\/auth/);
  await expect(page.locator('#password')).toBeVisible();
});

test('signing out in another tab signs this tab out too', async ({ page, context }) => {
  await page.goto('/finance/banking');
  await signInAtProvider(page, DEMO_USERS.ben);
  await expect(page.getByText(`Signed in as ${DEMO_USERS.ben.name}`)).toBeVisible();

  const other = await context.newPage();
  await other.goto('/finance');
  await expect(other.getByText(`Signed in as ${DEMO_USERS.ben.name}`)).toBeVisible();
  await other.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('heading', { name: 'You are signed out of Finance' })).toBeVisible();
  await expect(page.getByText('You signed out in another tab.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});
