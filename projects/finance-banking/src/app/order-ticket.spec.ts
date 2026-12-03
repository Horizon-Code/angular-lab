import { TestBed } from '@angular/core/testing';
import type { OrderDraftRequest } from '@lab/finance-data-access';
import { CASH_ACCOUNT, INSTRUMENTS, LIMIT_USD_DRAFT, MARKET_DRAFT, RATES } from '../testing/finance-fixtures';
import { OrderTicket } from './order-ticket';

async function render(draft: OrderDraftRequest | null = null) {
  await TestBed.configureTestingModule({ imports: [OrderTicket] }).compileComponents();
  const fixture = TestBed.createComponent(OrderTicket);
  fixture.componentRef.setInput('instruments', INSTRUMENTS);
  fixture.componentRef.setInput('cashAccount', CASH_ACCOUNT);
  fixture.componentRef.setInput('rates', RATES);
  fixture.componentRef.setInput('draft', draft);
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('OrderTicket', () => {
  it('enables review for a valid market buy', async () => {
    const { el } = await render();
    const button = el.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it('warns but does not block when cash looks insufficient (the backend decides)', async () => {
    const { fixture, el } = await render();
    const qty = el.querySelector('input[type="number"]') as HTMLInputElement;
    qty.value = '100';
    qty.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.querySelector('.warning')?.textContent).toContain('short');
    expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(false);
  });

  it('blocks review when the quantity is not a whole number', async () => {
    const { fixture, el } = await render();
    const qty = el.querySelector('input[type="number"]') as HTMLInputElement;
    qty.value = '1.5';
    qty.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.querySelector('.issues')?.textContent).toContain('whole number');
    expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('BR-1: Review order emits the draft the server will price (no review is shown by the ticket itself)', async () => {
    const { fixture, el } = await render();
    const sent: OrderDraftRequest[] = [];
    fixture.componentInstance.review.subscribe((d) => sent.push(d));
    (el.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    expect(sent).toEqual([MARKET_DRAFT]);
  });

  it('BR-6 / BR-11: starts from a kept draft (Back to ticket) and sends it again unchanged', async () => {
    const { fixture, el } = await render(LIMIT_USD_DRAFT);
    expect((el.querySelector('select') as HTMLSelectElement).value).toBe('ACME');
    expect((el.querySelectorAll('select')[1] as HTMLSelectElement).value).toBe('limit');
    const [qty, price] = [...el.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
    expect(qty.value).toBe('3');
    expect(price.value).toBe('210.5');
    const sent: OrderDraftRequest[] = [];
    fixture.componentInstance.review.subscribe((d) => sent.push(d));
    (el.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    expect(sent).toEqual([LIMIT_USD_DRAFT]);
  });
});
