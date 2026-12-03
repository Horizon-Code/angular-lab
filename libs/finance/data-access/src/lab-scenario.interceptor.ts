import { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { FINANCE_API } from './contract';

/** Header the server reads to provoke a failure, only when its `faults` profile is on. */
export const LAB_SCENARIO_HEADER = 'X-Lab-Scenario';

/**
 * The demo scenario for this page's lifetime. In-app navigations drop the query
 * string, so `?scenario=` is remembered the first time it is seen; a later URL
 * with a different `?scenario=` replaces it. Memory only: a new page load starts
 * again from its own URL.
 */
@Injectable({ providedIn: 'root' })
export class LabScenario {
  private remembered: string | null = null;

  current(): string | null {
    const fromUrl = new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
    if (fromUrl) this.remembered = fromUrl;
    return this.remembered;
  }
}

/**
 * Demo helper: `?scenario=server-error` in the page URL is forwarded to the
 * finance API as a header, also after in-app navigations (see `LabScenario`).
 * The server decides: with its `faults` profile off (production) it ignores
 * the header. Nothing is simulated in the browser.
 */
export const forwardLabScenario: HttpInterceptorFn = (req, next) => {
  if (!new URL(req.url, 'http://lab.local').pathname.startsWith(FINANCE_API)) {
    return next(req);
  }
  const scenario = inject(LabScenario).current();
  return scenario ? next(req.clone({ setHeaders: { [LAB_SCENARIO_HEADER]: scenario } })) : next(req);
};
