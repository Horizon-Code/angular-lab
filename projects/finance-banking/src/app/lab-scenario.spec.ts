import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { forwardLabScenario, LAB_SCENARIO_HEADER } from '@lab/finance-data-access';

/** `?scenario=` is only forwarded to the server, which decides whether to honour it. */
describe('forwardLabScenario', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([forwardLabScenario])), provideHttpClientTesting()],
    });
    return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
  }

  afterEach(() => history.replaceState(null, '', '/'));

  it('sends ?scenario= as a header on finance API calls', () => {
    history.replaceState(null, '', '/?scenario=server-error');
    const { http, backend } = setup();
    http.get('/api/finance/rates').subscribe();
    expect(backend.expectOne('/api/finance/rates').request.headers.get(LAB_SCENARIO_HEADER)).toBe('server-error');
  });

  it('adds nothing without ?scenario= or outside the finance API', () => {
    const { http, backend } = setup();
    http.get('/api/finance/rates').subscribe();
    expect(backend.expectOne('/api/finance/rates').request.headers.has(LAB_SCENARIO_HEADER)).toBe(false);

    history.replaceState(null, '', '/?scenario=empty');
    http.get('/assets/config.json').subscribe();
    expect(backend.expectOne('/assets/config.json').request.headers.has(LAB_SCENARIO_HEADER)).toBe(false);
  });
});
