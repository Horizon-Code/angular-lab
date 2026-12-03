import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { FINANCE_REQUEST_TIMEOUT, financeRequestTimeout } from '@lab/finance-data-access';

/** BR-12: a finance API call with no answer within 15 seconds is treated as a network failure. */
describe('financeRequestTimeout', () => {
  function setup(timeoutMs?: number) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([financeRequestTimeout])),
        provideHttpClientTesting(),
        ...(timeoutMs === undefined ? [] : [{ provide: FINANCE_REQUEST_TIMEOUT, useValue: timeoutMs }]),
      ],
    });
    return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
  }

  it('BR-12: waits 15 seconds in the product', () => {
    setup();
    expect(TestBed.inject(FINANCE_REQUEST_TIMEOUT)).toBe(15_000);
  });

  it('BR-12: fails an unanswered finance call like a network failure (status 0) and cancels it', async () => {
    const { http, backend } = setup(20);
    const failure = new Promise<unknown>((resolve) => http.get('/api/finance/orders/previews/pending').subscribe({ error: resolve }));
    const req = backend.expectOne('/api/finance/orders/previews/pending');
    const error = await failure;
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect((error as HttpErrorResponse).status).toBe(0);
    expect(req.cancelled).toBe(true);
  });

  it('leaves calls outside the finance API alone', async () => {
    const { http, backend } = setup(5);
    let answer: unknown;
    http.get('/assets/config.json').subscribe((body) => (answer = body));
    await new Promise((resolve) => setTimeout(resolve, 20));
    backend.expectOne('/assets/config.json').flush({ ok: true });
    expect(answer).toEqual({ ok: true });
  });
});
