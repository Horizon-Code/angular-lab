import { signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route } from '@angular/router';
import { FinanceSession } from '@lab/finance-security';
import { RemoteError } from '@lab/shared-ui';
import { FinanceHome } from './finance-home';
import { FinanceLayout } from './finance-layout';
import { forgetFinanceProducts } from './product-manifest';
import { routes } from './remote.routes';

/**
 * Level 2 builds its product menu, home and routes from finance.manifest.json (factory skill H5):
 * adding a product is configuration. An unreadable manifest is said, never shown as "no products",
 * and deeper URLs keep failing soft.
 */
describe('finance-shell from its manifest', () => {
  const manifest = {
    remotes: {
      'finance-crypto': { path: 'crypto', label: 'Crypto', order: 2 },
      'finance-banking': { entry: 'http://localhost:4202/remoteEntry.json', path: 'banking', label: 'Banking', order: 1, summary: 'Buy and sell.' },
      'finance-pensions': { entry: 'https://cdn.example.com/pensions/remoteEntry.json', path: 'pensions', label: 'Pensions', order: 3 },
    },
  };

  function serve(answer: 'ok' | 'down') {
    forgetFinanceProducts();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      answer === 'ok' ? new Response(JSON.stringify(manifest), { status: 200 }) : Promise.reject(new TypeError('Failed to fetch')),
    );
  }

  afterEach(() => vi.restoreAllMocks());

  async function render<T>(component: Type<T>) {
    TestBed.configureTestingModule({
      imports: [component],
      providers: [
        provideRouter([]),
        {
          provide: FinanceSession,
          useValue: { state: signal({ status: 'signed-in', user: { name: 'Ana Demo', username: 'ana' }, expiresAt: null }), signOutFailed: signal(false) },
        },
      ],
    });
    const fixture = TestBed.createComponent(component);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('the menu lists deployed products as links and announced ones as soon, in manifest order', async () => {
    serve('ok');
    const nav = (await render(FinanceLayout)).querySelector('nav[aria-label="Finance products"]');
    expect([...(nav?.querySelectorAll('a') ?? [])].map((a) => a.textContent?.trim())).toEqual(['Overview', 'Banking', 'Pensions']);
    expect(nav?.textContent).toContain('Crypto · soon');
  });

  it('the home lists the products from the same manifest', async () => {
    serve('ok');
    const home = await render(FinanceHome);
    expect([...home.querySelectorAll('a')].map((a) => a.textContent?.trim())).toEqual(['Banking', 'Pensions']);
    expect(home.textContent).toContain('Crypto (coming soon)');
    expect(home.textContent).toContain('Buy and sell.');
  });

  it('an unreadable manifest is announced, never shown as an empty list', async () => {
    serve('down');
    const home = await render(FinanceHome);
    expect(home.querySelector('[role="alert"]')?.textContent).toContain("Finance products can't be shown right now.");
    expect(home.querySelectorAll('li')).toHaveLength(0);
  });

  describe('routes', () => {
    const layout = routes[0];
    const children = layout.children as Route[];

    it('the overview matches only the industry URL; the products come lazily from the manifest after it', () => {
      expect(children[0]).toMatchObject({ path: '', pathMatch: 'full', component: FinanceHome });
      expect(children[1].path).toBe('');
      expect(children[1].loadChildren).toBeTypeOf('function');
    });

    it('one route per deployed product, none for an announced one', async () => {
      serve('ok');
      const productRoutes = (await TestBed.runInInjectionContext(() => children[1].loadChildren!())) as Route[];
      expect(productRoutes.map((r) => [r.path, r.title])).toEqual([
        ['banking', 'Banking · Angular Lab'],
        ['pensions', 'Pensions · Angular Lab'],
      ]);
    });

    it('with the manifest unreadable, any product URL shows the fail-soft card instead of redirecting', async () => {
      serve('down');
      const productRoutes = (await TestBed.runInInjectionContext(() => children[1].loadChildren!())) as Route[];
      expect(productRoutes).toEqual([{ path: '**', component: RemoteError, data: { area: 'Finance products' } }]);
    });
  });
});
