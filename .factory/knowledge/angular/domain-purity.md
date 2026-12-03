# Domain purity

_Checked against Angular 22.3 · December 2026_

## What belongs in the domain

Only the **business's** rules: types, validations, calculations. "A discount code cannot take the total below zero" is domain. The **application's** rules — navigation, forms, session, loading states — stay in Angular (components, stores, services). This is light hexagonal architecture, and it matches the split Angular Architects use (entities / application and facades / infrastructure), with each part in its own library.

## What the domain may not use

Enforced by `.factory/sensors/eslint-domain.mjs` on the paths in `factory.domain.json`, in the stop hook and in CI:

- `@angular/*`, `rxjs`, `@ngrx/*`;
- browser APIs: `window`, `document`, `localStorage`, `sessionStorage`, `fetch`, `navigator`, `location`, `history`, `XMLHttpRequest`, `indexedDB`, `WebSocket`, `Request`/`Response`/`Headers`, and the handles that lead to them (`globalThis`, `self`, `top`, `parent`, `frames`, `eval`);
- any npm package not on the project's **closed, approved list** (`allowedImports`), e.g. one decimal library for money;
- dynamic imports with a computed name, `import x = require(...)`, `typeof import(...)` of a forbidden module, and paths into `node_modules`;
- `eslint-disable` comments (inline configuration is off for the domain).

Which in-repo libraries the domain may import is Sheriff's job (universal rule 2: domain → domain only).

## Rules that depend on time

_This part is a convention, not enforced by the lint: `new Date()`, `Date.now()` and `Math.random()` are not flagged. The reviewer checks it._

A pure function cannot read the clock, or its tests depend on when they run. The pattern:

1. The **clock** lives in a utilities library, as one shared instance (an injectable `Clock` with `now()`; tests provide a fixed one).
2. The **domain function receives the time as data**: `isPromotionActive(at: Date, promotion: Promotion): boolean`.
3. The **store or service of the micro-frontend assembles them**: it asks the clock and passes the value to the domain.

The same applies to anything from the environment: random ids, the user's locale, feature flags. The domain gets values, never sources.

## Reusing the domain on the server

Pure domain code can run on the server only if the server is TypeScript. With a Java or .NET backend, the server re-validates with its own rules; keep both in step with **shared reference cases** (inputs and expected results in a data file that both test suites run), not shared code.
