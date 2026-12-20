// Smoke test of a micro-frontend tree, parametrised by factory.levels.json (Playwright).
//
// The project starts its apps (e.g. with its own CI step or Playwright webServer)
// and declares what to check; the factory brings the test:
//   - every declared level loads at its path and shows what it should;
//   - one copy of each shared package is loaded at runtime (no duplicated "singletons");
//   - with a remote down, its host shows the fail-soft error and the rest still works;
//   - a stale value left in storage is ignored when the URL brings no identifier.
//
// Run from the workspace root:
//   npx playwright test .factory/sensors/smoke-levels.spec.mjs
// (FACTORY_LEVELS=path/to/factory.levels.json to use another file.)
import { test, expect } from '@playwright/test';
import { readLevels } from './smoke-levels.config.mjs';

const cfg = readLevels(process.env.FACTORY_LEVELS ?? 'factory.levels.json');
const url = (path) => new URL(path, cfg.baseUrl).toString();

// When a test fails, show what the browser said: most federation failures only
// appear in the console (a remote that 404s, a shared package that does not resolve).
const browserErrors = new WeakMap();
test.beforeEach(async ({ page }) => {
  const errors = [];
  browserErrors.set(page, errors);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} (${r.failure()?.errorText})`));
});
test.afterEach(async ({ page }, testInfo) => {
  const errors = browserErrors.get(page) ?? [];
  if (testInfo.status !== testInfo.expectedStatus && errors.length) {
    console.log(`\n[browser] ${testInfo.title}\n  ${errors.slice(0, 20).join('\n  ')}`);
  }
});

test.describe('factory · micro-frontend levels', () => {
  for (const level of cfg.levels) {
    test(`level "${level.name}" loads at ${level.path}`, async ({ page }) => {
      await page.goto(url(level.path));
      await expect(page.getByText(level.expectText, { exact: false }).first()).toBeVisible();
    });
  }

  test('one copy of each shared package across all levels', async ({ page }) => {
    const loaded = new Set();
    page.on('response', (res) => {
      // Any response, not only 'script': with es-module-shims (Native Federation's import-map
      // polyfill) modules arrive as 'fetch'. Full URL: the same file from two origins is two copies.
      if (res.ok()) loaded.add(res.url());
    });
    const deepest = cfg.levels[cfg.levels.length - 1];
    await page.goto(url(deepest.path));
    await expect(page.getByText(deepest.expectText, { exact: false }).first()).toBeVisible();
    for (const { name, pattern } of cfg.sharedPackages) {
      const re = new RegExp(pattern);
      const copies = [...loaded].filter((p) => re.test(p));
      expect(copies, `${name} loaded ${copies.length} times: ${copies.join(', ')}`).toHaveLength(1);
    }
  });

  for (const down of cfg.remoteDown) {
    test(`with "${down.remote}" down, ${down.path} fails soft`, async ({ page }) => {
      await page.route(new RegExp(down.requestPattern), (route) => route.abort());
      await page.goto(url(down.path));
      await expect(page.getByText(down.expectFallbackText, { exact: false }).first()).toBeVisible();
      await expect(page.getByText(down.expectStillText, { exact: false }).first()).toBeVisible();
    });
  }

  for (const stale of cfg.staleData) {
    test(`a stale "${stale.key}" in ${stale.storage}Storage is ignored at ${stale.path}`, async ({ page }) => {
      await page.addInitScript(
        ({ storage, key, value }) => (storage === 'local' ? localStorage : sessionStorage).setItem(key, value),
        { storage: stale.storage, key: stale.key, value: stale.value },
      );
      await page.goto(url(stale.path));
      await expect(page.getByText(stale.readyText, { exact: false }).first()).toBeVisible();
      await expect(page.getByText(stale.mustNotShowText, { exact: false })).toHaveCount(0);
    });
  }
});
