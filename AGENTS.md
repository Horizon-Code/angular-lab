# AGENTS.md

Follow `.factory/AGENTS.md` (house rules) and `.factory/WORKFLOW.md` (spec → implement → review → test → PR). The agents live in `.claude/agents/`. Architecture detail and where new code goes: [`docs/architecture-boundaries.md`](docs/architecture-boundaries.md).

**Delegations (Rubén, written here as WORKFLOW requires):**
- *Spec approval* is delegated by Rubén to the orchestrating Claude session (since 9 Nov 2026): a spec with no open questions may go to implementation; Rubén reads the summary.
- *Merge* is delegated under conditions: the independent reviewer (clean context) approved; every CI check is green; no sensor was relaxed to get there; the reviewer never approves its own work. WORKFLOW step 6 also requires a protected `main`; it isn't yet (gate G3, Rubén). **Approved exception** (Rubén's plan, `planes/README.md`, 1 Dec 2026: "merge to main only with CI green"): until G3 is done, whoever merges reads the CI result on the PR first and never merges a red check. The exception ends when `main` is protected.

Lab-specific rules:

- Levels: `shell` (1) → `<industry>-shell` (2) → `<industry>-<product>` (3). Never a fourth level. See `.factory/knowledge/angular/micro-frontends.md`.
- Remotes expose `./routes` only. Hosts load them with `loadRemoteRoutes()` from `@lab/shared-ui`, never with the global `loadRemoteModule`.
- Only the bootstrapped app calls `initFederation()`; its instance reaches nested hosts through the `FEDERATION` token.
- Business rules go in `libs/<industry>/domain` with Vitest tests; components only call them.
- Domain knowledge for agents lives in this repo, not in the factory: finance orders → [`docs/domain/finance-orders.md`](docs/domain/finance-orders.md). The spec-writer and implementer read it for any finance feature.
- Boundaries are enforced by Sheriff (`sheriff.config.ts`, factory vocabulary): the factory's three universal rules (no app imports another; the domain depends only on domain code; test support never reaches production) plus the lab's permission table (shared design/utilities/contracts → everyone; an industry's domain and security → that industry; a product's domain and API client → that product). The domain-purity lint (`npm run lint`) keeps Angular, RxJS, browser APIs and unapproved packages out of `libs/*/domain`. Every rule that has a module today has a provoked violation in `factory.provocations.json` (`npm run lint:provoke`, in CI). The factory's Stop hook runs the checks in `factory.checks.json` when you finish: 3 attempts, then a block only a person lifts. **Agents cannot edit the sensors** (the guard denies it; see the next rule). Adding a library, approving a domain package or changing a shared rule needs a person.
- **Changing a sensor or a shared rule.** You cannot edit the files listed in `protectedPaths` of `factory.checks.json`: today `sheriff.config.ts`, `eslint.config.mjs`, `factory.*.json`, `vitest.domain.config.ts`, `contracts/finance/reference-cases.json` and `.github/`, plus the guard's own defaults (e.g. `factory.federation.json`, `factory.levels.json`). If your task needs a change there, stop and propose it: the exact change (e.g. the new reference case with its input and expected result), why it is needed and what breaks without it (which check or test would fail). A person approves and applies it. If the change touches money (fees, rounding, conversion, limits), say so explicitly; it needs careful review.
- For generic Angular questions use the `angular-developer` skill and the `angular-cli` MCP server (`ng mcp`); on Angular 22, OnPush is the default and new forms use Signal Forms.
- The backend is real: `server/finance-bff` (Java, Spring Boot) behind `/api/finance`; there is no mock API in the frontend. Its contract is generated: after changing the API, regenerate `contracts/finance/openapi.json` and run `npm run contract:generate` (see `docs/learn/02-contract-and-shared-rules.md`). Rules that exist on both sides are pinned by `contracts/finance/reference-cases.json`.
- A product's HTTP services are provided in the product's routes, never `providedIn: 'root'`: under the federated host, `root` is the shell's injector and its HttpClient has none of the product's interceptors.
- E2E: `npm run e2e` (Playwright, `e2e/`) against a fresh `npm run stack:demo` + `npm start`; CI runs it on every PR.
- Before a PR: `npm run lint`, `npm run lint:arch`, `npm test`, `npm run build` and `npm run contract:check` must pass; for server changes, `npm run server:test` (or the `server` CI job).
- Nothing from any private codebase. Domain rules are written from general industry practice.

## Failure scenarios

How tests provoke server errors, rejections, slow and empty responses:

- **Provoking failures (for the tester):**
  - *Component tests:* answer each HTTP call yourself with `provideHttpClientTesting()` and `HttpTestingController` (`flush` a body, a status, or `error(new ProgressEvent('error'))` for a network failure). Test data in the API's shape lives in `projects/finance-banking/src/testing/finance-fixtures.ts`.
  - *Against the running server (E2E, demo):* the server's `faults` profile (off by default; `npm run stack:demo` starts the local stack with it) reads the `X-Lab-Scenario` header: `accepted`, `requires-consent`, `rejected:insufficient-funds`, `rejected:market-closed`, `rejected:invalid-price`, `rejected:position-exceeded`, `server-error`, `slow`, `empty`; and for the review/confirmation flow (spec `banking-review-server-preview`): `confirm-rejected:{insufficient-funds|market-closed|invalid-price|position-exceeded|price-changed}`, `preview-expired`, `preview-not-found`, `place-server-error`, `place-error-after-placing`, `place-no-response` (the three `place-*` affect only the first confirmation of a preview), `pending-check-error`, `preview-load-error`, `discard-error`. The app remembers the last `?scenario=` for the page's lifetime, so in-app navigation keeps it. In the app, `?scenario=<name>` in the page URL forwards it. A network error can only be provoked in the browser (e.g. Playwright `route.abort()`).
