import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HOST_MANIFEST } from '@lab/shared-ui';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Industries</h1>
    <p class="lead">Each industry is its own micro-frontend, and a host for its products.</p>
    <ul class="grid">
      @if (unavailable) {
        <li role="alert">The list of industries can't be shown right now. Try again later.</li>
      }
      @for (industry of industries; track industry.name) {
        <li class="card" [class.disabled]="!industry.entry">
          <h2>
            @if (industry.entry) {
              <a [routerLink]="'/' + industry.path">{{ industry.label }}</a>
            } @else {
              {{ industry.label }} <small>coming soon</small>
            }
          </h2>
          @if (industry.summary) {
            <p>{{ industry.summary }}</p>
          }
          @if (industry.items.length) {
            <p class="products">{{ industry.items.join(' · ') }}</p>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    h1 { margin: 0 0 .25rem; }
    .lead { color: var(--lab-muted); margin: 0 0 1.5rem; }
    .grid { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: 1rem; }
    .card { background: var(--lab-surface); border: 1px solid var(--lab-border); border-radius: 12px; padding: 1rem 1.25rem; }
    .card.disabled { opacity: .6; }
    h2 { margin: 0 0 .5rem; font-size: 1.15rem; }
    small { font-weight: 400; color: var(--lab-muted); font-size: .8rem; }
    p { margin: 0 0 .5rem; }
    .products { color: var(--lab-muted); font-size: .9rem; }
  `,
})
export class Home {
  private readonly manifest = inject(HOST_MANIFEST);
  protected readonly industries = this.manifest.remotes;
  protected readonly unavailable = this.manifest.unavailable === true;
}
