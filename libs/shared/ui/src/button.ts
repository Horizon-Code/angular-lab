import { Component, input } from '@angular/core';

/**
 * The design system's button. Applied to a native `<button>` so keyboard,
 * form and disabled behaviour stay native:
 *
 *   <button labButton type="button" (click)="retry()">Try again</button>
 *   <button labButton variant="primary" [disabled]="busy()" [busy]="busy()">Confirm order</button>
 *
 * `busy` marks a running action (`aria-busy`) for assistive technology; bind
 * `disabled` as well when a second press must be impossible.
 */
@Component({
  selector: 'button[labButton]',
  template: `<ng-content />`,
  host: {
    class: 'lab-button',
    '[class.lab-button--primary]': "variant() === 'primary'",
    '[attr.aria-busy]': 'busy() ? "true" : null',
  },
  styles: `
    :host {
      font: inherit; font-weight: 600; padding: .55rem 1rem; border-radius: 8px; cursor: pointer;
      border: 1px solid currentColor; background: none; color: inherit;
    }
    :host(.lab-button--primary) { border-color: transparent; background: var(--lab-accent, #0f4c3a); color: var(--lab-bg, #faf9f6); }
    :host(:disabled) { opacity: .5; cursor: not-allowed; }
    :host([aria-busy='true']) { cursor: progress; }
    :host(:focus-visible) { outline: 2px solid var(--lab-focus, #0f6e56); outline-offset: 2px; }
  `,
})
export class LabButton {
  readonly variant = input<'primary' | 'secondary'>('secondary');
  readonly busy = input(false);
}
