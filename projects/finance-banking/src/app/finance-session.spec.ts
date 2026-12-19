import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { FINANCE_NAVIGATE, FinanceSession, financeSessionExpired, financeXsrf, provideFinanceXsrfToken, requireFinanceSession } from '@lab/finance-security';
import { firstValueFrom } from 'rxjs';

/**
 * Plan phase 5, front side. The finance session belongs to the finance industry: it is never
 * a root (global) service, an anonymous user is sent to sign in and comes back to the same URL,
 * a 401 mid-visit does the same, and signing out ends the session at the provider too.
 */
describe('finance session', () => {
  let navigate: ReturnType<typeof vi.fn<(url: string) => void>>;

  const route = {} as ActivatedRouteSnapshot;
  const at = (url: string) => ({ url }) as RouterStateSnapshot;

  function setUp(options: { withSession: boolean }): HttpTestingController {
    navigate = vi.fn<(url: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([financeSessionExpired])),
        provideHttpClientTesting(),
        { provide: FINANCE_NAVIGATE, useValue: navigate },
        ...(options.withSession ? [FinanceSession] : []),
      ],
    });
    return TestBed.inject(HttpTestingController);
  }

  function guard(url: string): Promise<unknown> {
    return TestBed.runInInjectionContext(() => requireFinanceSession(route, at(url))) as Promise<unknown>;
  }

  it('is not a root service: the root shell (and any other industry) cannot get one', () => {
    setUp({ withSession: false });
    expect(() => TestBed.inject(FinanceSession)).toThrow(/No provider/);
  });

  it('sends an anonymous user to sign in and back to the same URL, and does not open the page', async () => {
    const http = setUp({ withSession: true });
    const allowed = guard('/finance/banking/review/pv_abc?scenario=slow');
    http.expectOne('/api/finance/session').flush({ authenticated: false });

    expect(await allowed).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/api/finance/login?returnTo=%2Ffinance%2Fbanking%2Freview%2Fpv_abc%3Fscenario%3Dslow');
  });

  it('lets a signed-in user in and remembers who they are', async () => {
    const http = setUp({ withSession: true });
    const allowed = guard('/finance/banking');
    http.expectOne('/api/finance/session').flush({ authenticated: true, user: { name: 'Ana Demo', username: 'ana' }, expiresAt: '2026-12-19T18:00:00Z' });

    expect(await allowed).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(TestBed.inject(FinanceSession).state()).toEqual({
      status: 'signed-in',
      user: { name: 'Ana Demo', username: 'ana' },
      expiresAt: '2026-12-19T18:00:00Z',
    });
  });

  it('opens the page when the session check itself fails, so the page can show its error and Try again', async () => {
    const http = setUp({ withSession: true });
    const allowed = guard('/finance/banking');
    http.expectOne('/api/finance/session').error(new ProgressEvent('error'));

    expect(await allowed).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    expect(TestBed.inject(FinanceSession).state().status).toBe('unavailable');
  });

  it('sends the user to sign in again when the session ends during the visit (401)', async () => {
    const http = setUp({ withSession: false });
    const call = firstValueFrom(TestBed.inject(HttpClient).get('/api/finance/instruments'));
    http.expectOne('/api/finance/instruments').flush(
      { type: '/problems/unauthenticated', title: 'Unauthorized', status: 401, detail: 'Sign in to continue.' },
      { status: 401, statusText: 'Unauthorized' },
    );

    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0]).toMatch(/^\/api\/finance\/login\?returnTo=%2F/);
  });

  it('leaves other errors to the page', async () => {
    const http = setUp({ withSession: false });
    const call = firstValueFrom(TestBed.inject(HttpClient).get('/api/finance/instruments'));
    http.expectOne('/api/finance/instruments').flush({}, { status: 500, statusText: 'Server Error' });

    await expect(call).rejects.toMatchObject({ status: 500 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('signs out on the server, then at the identity provider', async () => {
    const http = setUp({ withSession: true });
    const session = TestBed.inject(FinanceSession);
    const done = session.signOut();
    const request = http.expectOne('/api/finance/logout');
    expect(request.request.method).toBe('POST');
    request.flush({ logoutUrl: 'http://localhost:8180/realms/lab/protocol/openid-connect/logout?client_id=finance-bff' });
    await done;

    expect(session.state()).toEqual({ status: 'signed-out', elsewhere: false });
    expect(navigate).toHaveBeenCalledWith('http://localhost:8180/realms/lab/protocol/openid-connect/logout?client_id=finance-bff');
  });

  it('says so when signing out failed, and stays where it is', async () => {
    const http = setUp({ withSession: true });
    const session = TestBed.inject(FinanceSession);
    const done = session.signOut();
    http.expectOne('/api/finance/logout').error(new ProgressEvent('error'));
    await done;

    expect(session.signOutFailed()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('sends finance\'s CSRF token from an HttpClient below the root (regression: the root token extractor ignored finance\'s cookie name)', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    // The shape of the federated app: the root (shell) has a plain HttpClient; finance's lives in a child injector.
    const finance = createEnvironmentInjector(
      [provideHttpClient(financeXsrf), provideHttpClientTesting(), provideFinanceXsrfToken()],
      TestBed.inject(EnvironmentInjector),
    );
    document.cookie = 'XSRF-TOKEN=someone-elses; path=/';
    document.cookie = 'FINANCE_XSRF=finance-token; path=/';
    try {
      finance.get(HttpClient).post('/api/finance/orders/previews', {}).subscribe();
      const sent = finance.get(HttpTestingController).expectOne('/api/finance/orders/previews');
      expect(sent.request.headers.get('X-FINANCE-XSRF')).toBe('finance-token');
      sent.flush({});
    } finally {
      document.cookie = 'XSRF-TOKEN=; path=/; max-age=0';
      document.cookie = 'FINANCE_XSRF=; path=/; max-age=0';
      finance.destroy();
    }
  });
});
