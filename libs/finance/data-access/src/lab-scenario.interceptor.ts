import { HttpInterceptorFn } from '@angular/common/http';
import { FINANCE_API } from './contract';

/** Header the server reads to provoke a failure, only when its `faults` profile is on. */
export const LAB_SCENARIO_HEADER = 'X-Lab-Scenario';

/**
 * Demo helper: `?scenario=server-error` in the page URL is forwarded to the
 * finance API as a header. The server decides: with its `faults` profile off
 * (production) it ignores the header. Nothing is simulated in the browser.
 */
export const forwardLabScenario: HttpInterceptorFn = (req, next) => {
  const scenario = new URLSearchParams(globalThis.location?.search ?? '').get('scenario');
  if (!scenario || !new URL(req.url, 'http://lab.local').pathname.startsWith(FINANCE_API)) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { [LAB_SCENARIO_HEADER]: scenario } }));
};
