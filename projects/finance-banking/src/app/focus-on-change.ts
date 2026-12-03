import { afterRenderEffect, ElementRef, inject } from '@angular/core';

/**
 * Focus management for step and state changes: whenever `view()` changes, focus
 * moves to the element marked `data-focus` in the new view (a heading or a
 * message with `tabindex="-1"`), so keyboard and screen-reader users land on
 * what just appeared instead of on a button that disappeared. Views without a
 * `data-focus` element (loading messages) leave focus alone. Must run in a
 * component's injection context.
 */
export function focusOnChange(view: () => string): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef);
  let shown: string | undefined;
  afterRenderEffect(() => {
    const current = view();
    if (current === shown) return;
    shown = current;
    host.nativeElement.querySelector<HTMLElement>('[data-focus]')?.focus();
  });
}
