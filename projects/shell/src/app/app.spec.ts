import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { HOST_MANIFEST, parseHostManifest } from '@lab/shared-ui';
import { App } from './app';
import { routes } from './app.routes';

/** The root shell builds its menu and routes from its manifest: it knows no industry by name. */
describe('Shell', () => {
  const manifest = parseHostManifest({
    remotes: {
      'health-shell': { path: 'health', label: 'Health', order: 2 },
      'finance-shell': { entry: 'http://localhost:4201/remoteEntry.json', path: 'finance', label: 'Finance', order: 1 },
      'retail-shell': { entry: 'https://cdn.example.com/retail/remoteEntry.json', path: 'retail', label: 'Retail', order: 3 },
    },
  }).manifest;

  async function render() {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes(manifest)), { provide: HOST_MANIFEST, useValue: manifest }],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows each deployed industry as a link and an announced one as coming soon, in manifest order', async () => {
    const nav = (await render()).querySelector('nav[aria-label="Industries"]');
    expect([...(nav?.querySelectorAll('a') ?? [])].map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      ['Finance', '/finance'],
      ['Retail', '/retail'],
    ]);
    expect(nav?.textContent).toContain('Health · soon');
  });

  it('has one route per deployed industry, from the manifest, and none for an announced one', async () => {
    await render();
    const paths = TestBed.inject(Router).config.map((r) => r.path);
    expect(paths).toEqual(['', 'finance', 'retail', '**']);
  });
});
