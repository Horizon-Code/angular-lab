import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CASH_ACCOUNT, INSTRUMENTS, RATES } from '../testing/finance-fixtures';
import { TicketPage } from './ticket-page';

/**
 * Spec banking-review, AC-1 – AC-4. Each test answers the three reads itself
 * through Angular's HttpTestingController: no mock API in the product.
 */
function render() {
  TestBed.configureTestingModule({
    imports: [TicketPage],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(TicketPage);
  const http = TestBed.inject(HttpTestingController);
  const el = fixture.nativeElement as HTMLElement;
  const text = () => el.textContent ?? '';
  const button = (name: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);

  /** Answers the three reads the ticket makes. */
  const answer = (instruments: readonly object[] = INSTRUMENTS) => {
    http.expectOne('/api/finance/instruments').flush([...instruments]);
    http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
    http.expectOne('/api/finance/rates').flush(RATES);
  };
  return { fixture, http, el, text, button, answer };
}

// Every request a test triggers must be answered by that test.
afterEach(() => TestBed.inject(HttpTestingController).verify());

describe('TicketPage — the ticket loads from the API', () => {
  it('AC-1: shows a loading message and no form while the API answers', async () => {
    const { fixture, el, text, answer } = render();
    fixture.detectChanges(); // requests are pending: no whenStable here, it would wait for them
    expect(text()).toContain('Loading instruments and your cash account…');
    expect(el.querySelector('form')).toBeNull();
    answer();
  });

  it('AC-2: shows instruments, cash account and estimate from the API', async () => {
    const { fixture, el, text, answer } = render();
    fixture.detectChanges();
    answer();
    await fixture.whenStable();
    const options = [...el.querySelectorAll('option')].map((o) => o.value);
    expect(options).toEqual(expect.arrayContaining(['VWCE', 'ACME', 'BRIT']));
    expect(text()).toContain('Everyday account (EUR): 5000 EUR');
    expect(text()).toContain('Estimated cost: 128.4 EUR');
  });

  const failures: [string, (req: TestRequest) => void][] = [
    ['a server error', (req) => req.flush({ status: 500 }, { status: 500, statusText: 'Server Error' })],
    ['a network error', (req) => req.error(new ProgressEvent('error'))],
  ];

  it.each(failures)(
    'AC-3: shows an error with Try again (not an empty ticket) on %s, and the ticket after a successful retry',
    async (_name, fail) => {
      const { fixture, http, el, text, button, answer } = render();
      document.body.appendChild(el);
      fixture.detectChanges();
      fail(http.expectOne('/api/finance/instruments'));
      http.expectOne('/api/finance/cash-account').flush(CASH_ACCOUNT);
      http.expectOne('/api/finance/rates').flush(RATES);
      await fixture.whenStable();
      expect(text()).toContain("We couldn't load your instruments and cash account.");
      expect(el.querySelector('[role="alert"]')).not.toBeNull();
      expect(el.querySelector('form')).toBeNull();

      button('Try again')!.click();
      fixture.detectChanges();
      answer();
      await fixture.whenStable();
      expect(el.querySelector('form')).not.toBeNull();
      expect(text()).not.toContain("We couldn't load");
      expect(document.activeElement?.textContent).toBe('Buy or sell');
      el.remove();
    },
  );

  it('AC-4: says there is nothing to trade when the API returns no instruments', async () => {
    const { fixture, el, text, answer } = render();
    fixture.detectChanges();
    answer([]);
    await fixture.whenStable();
    expect(text()).toContain('There are no instruments available to trade right now.');
    expect(el.querySelector('form')).toBeNull();
  });
});
