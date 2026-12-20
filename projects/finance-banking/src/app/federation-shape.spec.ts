import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FINANCE_REQUEST_TIMEOUT, LAB_SCENARIO_HEADER } from '@lab/finance-data-access';
import { INSTRUMENTS, PREVIEW_ID, preview } from '../testing/finance-fixtures';
import { routes } from './remote.routes';

/**
 * Regression: in the federated app the root injector belongs to the shell, whose
 * HttpClient has no banking interceptors. Banking's own HttpClient lives in the
 * providers of its routes (remote.routes.ts). Every call of the flow, including
 * the commands of FinanceApi, must go through banking's client: scenario header
 * and the BR-12 timeout. This reproduces that shape with the REAL banking routes
 * under a root that only has a plain `provideHttpClient()`, and answers at the
 * fetch level (banking uses withFetch(); HttpTestingController can't reach a
 * child injector's backend).
 */
const SHORT_TIMEOUT_MS = 200;

interface Call {
  readonly url: string;
  readonly method: string;
  readonly scenario: string | null;
  readonly signal?: AbortSignal | null;
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('banking under a host (federation shape)', () => {
  const calls: Call[] = [];

  beforeEach(() => {
    calls.length = 0;
    history.replaceState(null, '', '/?scenario=place-no-response');
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? 'GET', scenario: headers.get(LAB_SCENARIO_HEADER), signal: init?.signal });
      if (url.endsWith(`/orders/previews/${PREVIEW_ID}`)) return Promise.resolve(json(preview()));
      if (url.endsWith('/instruments')) return Promise.resolve(json(INSTRUMENTS));
      // POST /orders: the server never answers (place-no-response); only an abort ends it.
      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
      );
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    history.replaceState(null, '', '/');
    document.body.innerHTML = '';
  });

  it('BR-12 / AC-21: the confirmation carries X-Lab-Scenario and times out, through banking’s own HttpClient', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), // the host's client: no banking interceptors
        provideRouter(routes),
        { provide: FINANCE_REQUEST_TIMEOUT, useValue: SHORT_TIMEOUT_MS },
      ],
    });
    const harness = await RouterTestingHarness.create();
    const el = harness.fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const settle = async (ms = 0) => {
      for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, ms));
        harness.fixture.detectChanges();
      }
    };

    await harness.navigateByUrl(`/review/${PREVIEW_ID}`);
    await settle(5);
    const confirm = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Confirm order');
    expect(confirm).toBeDefined();
    // Reads of the API made from components already used banking's client (features.json is a
    // static file of the product, read with fetch, not an API call).
    const apiReads = calls.filter((c) => c.method === 'GET' && c.url.includes('/api/finance'));
    expect(apiReads.length).toBeGreaterThan(0);
    expect(apiReads.every((c) => c.scenario === 'place-no-response')).toBe(true);

    confirm!.click();
    await settle();
    const place = calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/finance/orders'));
    expect(place?.scenario).toBe('place-no-response');

    await new Promise((resolve) => setTimeout(resolve, SHORT_TIMEOUT_MS + 50));
    await settle();
    expect(place?.signal?.aborted).toBe(true);
    expect(el.textContent).toContain("We couldn't confirm whether your order was placed.");
  });
});
