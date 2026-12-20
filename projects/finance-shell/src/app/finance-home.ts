import { ChangeDetectionStrategy, Component, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import { financeProducts } from './product-manifest';

@Component({
  selector: 'finance-home',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Finance</h1>
    <p class="lead">An industry micro-frontend that hosts its own products. Each product deploys on its own.</p>
    @if (products.isLoading()) {
      <p role="status">Loading products…</p>
    } @else if (products.value()?.unavailable) {
      <p role="alert">Finance products can't be shown right now. Try again later.</p>
    } @else {
    <ul>
      @for (product of products.value()?.remotes ?? []; track product.name) {
        <li>
          @if (product.entry) {
            <a [routerLink]="product.path">{{ product.label }}</a>
          } @else {
            {{ product.label }} (coming soon)
          }
          @if (product.summary) {
            — {{ product.summary }}
          }
        </li>
      }
    </ul>
    }
  `,
  styles: `
    h1 { margin: 0 0 .25rem; }
    .lead { color: var(--lab-muted); margin: 0 0 1rem; }
    li { margin: .25rem 0; }
  `,
})
export class FinanceHome {
  /** Products come from this industry's manifest: adding one is configuration, not code. */
  protected readonly products = resource({ loader: () => financeProducts() });
}
