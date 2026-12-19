import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * One copy of each shared package across the three levels (factory.levels.json "sharedPackages").
 * Lab-side version of the factory's check: Native Federation runs es-module-shims in shim mode, so
 * modules arrive through fetch() as well as <script>; both are counted. Two copies of a "singleton"
 * (e.g. two @angular/core) would mean two injectors and subtle bugs.
 */
interface Levels {
  readonly levels: readonly { readonly path: string; readonly expectText: string }[];
  readonly sharedPackages: readonly { readonly name: string; readonly pattern: string }[];
}

const cfg = JSON.parse(readFileSync('factory.levels.json', 'utf8')) as Levels;

test('one copy of each shared package across all three levels (script and fetch)', async ({ page }) => {
  const loaded = new Set<string>();
  page.on('response', (res) => {
    const type = res.request().resourceType();
    if (type === 'script' || type === 'fetch') loaded.add(res.url()); // full URL: the same file from two origins is two copies
  });
  const deepest = cfg.levels[cfg.levels.length - 1];
  await page.goto(deepest.path);
  await expect(page.getByText(deepest.expectText).first()).toBeVisible();

  for (const { name, pattern } of cfg.sharedPackages) {
    const re = new RegExp(pattern);
    const copies = [...loaded].filter((url) => re.test(url));
    expect(copies, `${name} loaded ${copies.length} times: ${copies.join(', ')}`).toHaveLength(1);
  }
});
