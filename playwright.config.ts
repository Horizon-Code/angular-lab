import { defineConfig, devices } from '@playwright/test';

/**
 * E2E suite for the finance session (phase 5) and the banking order flow (specs/banking-review.md AC-1 – AC-4,
 * specs/banking-review-server-preview.md AC-5 – AC-29), run against the REAL
 * stack. Nothing is mocked in the browser except network failures
 * (`route.abort()`), as AGENTS.md "Failure scenarios" declares.
 *
 * The stack is started outside Playwright (CI does it):
 *   FINANCE_PROFILES=faults docker compose up -d --build --wait   # PostgreSQL + Keycloak + finance-bff :8080, faults ON
 *   npm start                                                     # shell 4200 → finance-shell 4201 → finance-banking 4202
 *   npm run e2e
 *
 * The stack must be FRESH (new database volume): every test uses the one demo
 * client (5,000 EUR) and every placed buy stays open and reserves cash (BR-9).
 * The suite places about a dozen 1–2 × VWCE buys (~130–260 EUR each), well
 * within the demo cash, but repeated runs on the same database eventually
 * exhaust it and previews start being rejected with insufficient funds.
 *
 * Outputs go under dist/ (git-ignored, and ignored by ESLint, which would
 * otherwise lint the HTML report's bundled JavaScript).
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  globalSetup: './e2e/support/global-setup.ts',
  outputDir: './dist/e2e/test-results',
  fullyParallel: false,
  // One server, one demo client, one pending preview per client: tests must not overlap.
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: './dist/e2e/report', open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'off',
    // "Valid until {HH:mm}" is shown in the browser's time zone; the tests compute it in the same zone.
    timezoneId: 'Europe/Madrid',
    locale: 'en-US',
    // Every test starts signed in as ana (global setup signs in through Keycloak once).
    // e2e/finance-session.e2e.ts starts from a clean browser where it needs to.
    storageState: 'dist/e2e/.auth/ana.json',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // The factory's smoke test of the three levels, parametrised by factory.levels.json (phase 8):
    // every level loads, one copy of each shared package, and each nested level fails soft.
    { name: 'levels', testDir: './.factory/sensors', testMatch: 'smoke-levels.spec.mjs', use: { ...devices['Desktop Chrome'] } },
  ],
});
