import { formatNumber } from '@angular/common';
import { inject, LOCALE_ID, Pipe, PipeTransform } from '@angular/core';
import type { Money } from '@lab/finance-data-access';

/** Shows money as the spec does: two decimals and the currency code (`1,650.20 EUR`). */
@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  private readonly locale = inject(LOCALE_ID);

  transform(value: Money): string {
    return `${formatNumber(value.amount, this.locale, '1.2-2')} ${value.currency}`;
  }
}
