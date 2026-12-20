import { defineConfig, devices } from '@playwright/test';

/**
 * Smoke of the lab deployed on Kubernetes (plan phase 9), run by the CI job "Kubernetes (kind + Helm)":
 * the factory's three-level smoke against the single entry, with the cluster's own levels file
 * (deploy/k8s/factory.levels.k8s.json): same levels and texts as factory.levels.json, but every
 * micro-frontend comes from {publicUrl}/remotes/<name>/ instead of its own port.
 *
 *   kubectl port-forward svc/edge 4200:8080 &
 *   npx playwright test -c playwright.k8s.config.ts
 */
process.env['FACTORY_LEVELS'] ??= 'deploy/k8s/factory.levels.k8s.json';

export default defineConfig({
  globalSetup: './e2e/support/k8s-setup.ts',
  outputDir: './dist/e2e-k8s/test-results',
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'off',
    locale: 'en-US',
    storageState: 'dist/e2e/.auth/ana.json',
  },
  projects: [
    { name: 'levels', testDir: './.factory/sensors', testMatch: 'smoke-levels.spec.mjs', use: { ...devices['Desktop Chrome'] } },
  ],
});
