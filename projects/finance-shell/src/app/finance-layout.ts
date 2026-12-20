import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, inject, resource, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FinanceSession } from '@lab/finance-security';
import { LabButton } from '@lab/shared-ui';
import { financeProducts } from './product-manifest';

/**
 * The finance industry's frame: its product menu and its session (who is signed in, sign out).
 * When the user signs out in another tab, this tab stops showing finance at once.
 */
@Component({
  selector: 'finance-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LabButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let state = session.state();
    @if (state.status === 'signed-out') {
      <section class="signed-out" role="status">
        <h2 #signedOutHeading tabindex="-1">You are signed out of Finance</h2>
        @if (state.elsewhere) {
          <p>You signed out in another tab.</p>
        }
        <button labButton variant="primary" type="button" (click)="signIn()">Sign in</button>
      </section>
    } @else {
      <div class="finance">
        <nav aria-label="Finance products">
          <p class="label">Finance</p>
          <a routerLink="./" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Overview</a>
          @for (product of products.value()?.remotes ?? []; track product.name) {
            @if (product.entry) {
              <a [routerLink]="product.path" routerLinkActive="active">{{ product.label }}</a>
            } @else {
              <span class="soon" aria-disabled="true">{{ product.label }} · soon</span>
            }
          }
          @if (state.status === 'signed-in') {
            <div class="who">
              <p>Signed in as <strong>{{ state.user.name }}</strong></p>
              <button labButton type="button" [disabled]="signingOut()" [busy]="signingOut()" (click)="signOut()">Sign out</button>
              @if (session.signOutFailed()) {
                <p class="error" role="alert">We couldn't sign you out. Try again.</p>
              }
            </div>
          }
        </nav>
        <section class="content"><router-outlet /></section>
      </div>
    }
  `,
  styles: `
    .finance { display: grid; grid-template-columns: 12rem 1fr; gap: 1.5rem; }
    nav { display: flex; flex-direction: column; gap: .25rem; }
    .label { font-size: .75rem; text-transform: uppercase; letter-spacing: .08em; color: var(--lab-muted); margin: 0 0 .5rem; }
    nav a { text-decoration: none; color: var(--lab-ink); padding: .4rem .6rem; border-radius: 8px; }
    nav a.active { background: var(--lab-accent-soft); color: var(--lab-accent); font-weight: 600; }
    .soon { color: var(--lab-muted); opacity: .6; padding: .4rem .6rem; font-size: .9rem; }
    .who { margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--lab-line, #d9d7cf); font-size: .9rem; }
    .who p { margin: 0 0 .5rem; }
    .error { color: var(--lab-danger, #993c1d); }
    .signed-out { max-width: 32rem; }
    @media (max-width: 40rem) { .finance { grid-template-columns: 1fr; } nav { flex-direction: row; flex-wrap: wrap; } }
  `,
})
export class FinanceLayout {
  protected readonly session = inject(FinanceSession);
  /** The product menu and the product routes come from the same manifest. */
  protected readonly products = resource({ loader: () => financeProducts() });
  private readonly router = inject(Router);
  protected readonly signingOut = signal(false);
  private readonly signedOutHeading = viewChild<ElementRef<HTMLElement>>('signedOutHeading');

  constructor() {
    // Signed out in another tab: the focused element just disappeared; move focus to what replaced it.
    afterRenderEffect(() => this.signedOutHeading()?.nativeElement.focus());
  }

  protected signIn(): void {
    this.session.signIn(this.router.url);
  }

  protected async signOut(): Promise<void> {
    this.signingOut.set(true);
    try {
      await this.session.signOut();
    } finally {
      this.signingOut.set(false);
    }
  }
}
