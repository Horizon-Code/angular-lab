# AGENTS.md

Follow `.factory/AGENTS.md` (house rules) and `.factory/WORKFLOW.md` (spec → implement → review → test → PR). The agents live in `.claude/agents/`.

Lab-specific rules:

- Levels: `shell` (1) → `<industry>-shell` (2) → `<industry>-<product>` (3). Never a fourth level. See `.factory/knowledge/angular/micro-frontends.md`.
- Remotes expose `./routes` only. Hosts load them with `loadRemoteRoutes()` from `@lab/shared-ui`, never with the global `loadRemoteModule`.
- Only the bootstrapped app calls `initFederation()`; its instance reaches nested hosts through the `FEDERATION` token.
- Business rules go in `libs/<industry>/domain` with Vitest tests; components only call them.
- Domain knowledge for agents lives in this repo, not in the factory: finance orders → [`docs/domain/finance-orders.md`](docs/domain/finance-orders.md). The spec-writer and implementer read it for any finance feature.
- Boundaries are enforced by Sheriff (`sheriff.config.ts`): no app imports another app; the root shell sees shared UI only; levels 2–3 see shared UI and their own industry's domain. A Stop hook runs `npm run lint:arch` and the domain tests when you finish.
- For generic Angular questions use the `angular-developer` skill and the `angular-cli` MCP server (`ng mcp`); on Angular 22, OnPush is the default and new forms use Signal Forms.
- The backend is real: `server/finance-bff` (Java, Spring Boot) behind `/api/finance`; there is no mock API in the frontend. Its contract is generated: after changing the API, regenerate `contracts/finance/openapi.json` and run `npm run contract:generate` (see `docs/learn/02-contract-and-shared-rules.md`). Rules that exist on both sides are pinned by `contracts/finance/reference-cases.json`.
- **Provoking failures (for the tester):**
  - *Component tests:* answer each HTTP call yourself with `provideHttpClientTesting()` and `HttpTestingController` (`flush` a body, a status, or `error(new ProgressEvent('error'))` for a network failure). Test data in the API's shape lives in `projects/finance-banking/src/testing/finance-fixtures.ts`.
  - *Against the running server (E2E, demo):* the server's `faults` profile (off by default; `npm run stack:demo` starts the local stack with it) reads the `X-Lab-Scenario` header: `accepted`, `requires-consent`, `rejected:insufficient-funds`, `rejected:market-closed`, `rejected:invalid-price`, `rejected:position-exceeded`, `server-error`, `slow`, `empty`. In the app, `?scenario=<name>` in the page URL forwards it. A network error can only be provoked in the browser (e.g. Playwright `route.abort()`).
- Before a PR: `npm run lint:arch`, `npm test`, `npm run build` and `npm run contract:check` must pass; for server changes, `npm run server:test` (or the `server` CI job).
- Nothing from any private codebase. Domain rules are written from general industry practice.
