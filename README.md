# Angular Lab

A **hierarchical micro-frontend** workspace in modern Angular (v22): a root shell loads one micro-frontend per industry, and each industry is itself a host for its own products. Every feature is specified, built, reviewed and tested by the agents of [angular-agent-factory](https://github.com/Horizon-Code/angular-agent-factory), with a human accountable for what ships.

![Banking order ticket running inside the Finance shell, inside the root shell](docs/img/banking.png)

## Architecture

```mermaid
flowchart TD
  S["shell<br/>level 1 · root host"] --> F["finance-shell<br/>level 2 · industry (remote + host)"]
  S -.-> H["health-shell<br/>level 2 · coming soon"]
  F --> B["finance-banking<br/>level 3 · buy/sell equities & ETFs"]
  F -.-> C["finance-crypto<br/>level 3 · coming soon"]
  B -- "/api/finance" --> BFF["finance-bff<br/>Java · Spring Boot · BFF"]
  BFF --> DB[("PostgreSQL")]
  BFF --> IDP["OIDC provider<br/>Keycloak locally · Entra ID in Azure"]
  BFF --> CORE["core bank<br/>simulated adapter behind a port"]
```

The browser sees **one origin**: the three apps and `/api/finance` are served from the same host (the dev proxy locally, an ingress in Kubernetes and Azure). `finance-bff` is a backend for frontend, not a core banking system: the "core bank" does not exist and is replaced by a simulated adapter inside the server.

| Level | App | Port | Role |
|---|---|---|---|
| 1 | `shell` | 4200 | Root host. Initialises Native Federation once. Its routes and menu are built from `federation.manifest.json`: it knows no industry by name. |
| 2 | `finance-shell` | 4201 | Industry micro-frontend. Exposed to the root as `./routes`, and a host for finance products: routes and menu built from its own `finance.manifest.json`. |
| 3 | `finance-banking` | 4202 | Product: order ticket for equities and ETFs. Exposed to the Finance shell as `./routes`. |

Adding an industry is adding a sibling level-2 app; it never touches another industry. Each app deploys on its own and also runs standalone.

### Decisions worth reading

- **One federation runtime.** Only the bootstrapped app calls `initFederation()`. Its instance is provided through Angular DI (`FEDERATION` token in `@lab/shared-ui`), so a nested host registers its products with `initRemoteEntry` instead of initialising federation again. See [`load-remote-routes.ts`](libs/shared/ui/src/load-remote-routes.ts).
- **Architecture as an executable contract.** [Sheriff](https://github.com/softarc-consulting/sheriff) (Angular Architects) enforces the factory's three universal rules — no app imports another, the domain depends only on domain code, test support never reaches production — plus this lab's permission table: shared design, utilities and contracts for everyone; an industry's domain and security for that industry only; a product's domain and API client for that product only. A lint keeps Angular, RxJS, browser APIs and unapproved packages out of the domain. **Every rule that has a module today has a provoked violation that CI runs** (`npm run lint:provoke`): the rule must fail when broken, or the build fails. Agents can't edit these sensors; a person does. One of the original rules only became correct after a provoked test caught it being too permissive ([the spike](docs/spikes/2026-11-factory-layers.md)).
- **Depth 2, on purpose.** Luca Mezzalira's boundary rules say micro-frontends should not nest (depth 1). This lab nests one level deeper deliberately, and only as a route-level vertical split: each level is a full host for its domain, nothing is composed at component level, at most three deployed units share a view, and every level fails soft. Whether the extra level pays off is what the v2 monolith-vs-federation measurement is for.
- **Routes and menu are configuration.** Each host reads its own manifest at start-up: which remotes exist, where they are deployed, and the URL segment, label and order of each. The routes and the menu are built from that one list, so they can't drift apart. Adding an industry or a product changes a manifest and deploys that micro-frontend; no host is rebuilt. An announced remote with no deployment shows as "soon" and gets no route. Invalid entries are skipped with a logged reason instead of breaking the host. See [`remote-manifest.ts`](libs/shared/ui/src/remote-manifest.ts).
- **Fail soft.** If a remote is down, its host renders an error card with retry; the rest of the app keeps working.

  ![Banking down: the Finance shell still works and shows an error card](docs/img/fail-soft.png)

- **Business rules are framework-free.** `@lab/finance-domain` holds money, currency conversion (including minor units: 100 GBp = 1 GBP), order validation and buying-power checks, with unit tests named after the rules.
- **The frontend informs, the backend decides.** The buying-power check warns ("your cash looks short") but never blocks the order; the bank's validation at review is final. Rules the client can fully verify (whole quantity, tick size, available position) do block.
- **Domain knowledge belongs to the project.** The finance rules the agents follow live in [`docs/domain/`](docs/domain/finance-orders.md), not in the factory. The factory stays reusable for any industry; this lab is where finance lives.
- **A real server; only the core bank is simulated.** Banking calls `finance-bff` over real HTTP; there is no mock API in the frontend. Data lives in PostgreSQL (Flyway migrations, `NUMERIC` money). The core bank — the system that would really execute orders — does not exist: a deterministic adapter stands in for it behind a port (`CoreBankingGateway`). Failures (closed market, rejections, consent, 500s, slowness, an empty list) are provoked **on the server** with the `faults` profile and an `X-Lab-Scenario` header; the profile is off by default and a test proves the header is ignored without it. Locally, `?scenario=server-error` in the app URL is forwarded to the server. See [`docs/learn/03-ports-adapters-and-fault-injection.md`](docs/learn/03-ports-adapters-and-fault-injection.md).
- **A Java BFF behind the frontend.** `server/finance-bff` (Spring Boot, Java LTS, Maven) owns the web's contract and is the only thing the browser talks to. Inside it, hexagonal-light layers — `api` → `application` → `domain`, `infrastructure` implementing ports — and the domain is pure Java. ArchUnit enforces both rules in CI, and a provoked test proves each rule still fails on code that breaks it. See [`docs/learn/01-bff-and-layers.md`](docs/learn/01-bff-and-layers.md).
- **One contract, generated.** The server publishes OpenAPI; [`contracts/finance/openapi.json`](contracts/finance/openapi.json) is committed and a server test fails if it drifts from the code; the TypeScript types in `libs/finance/data-access` are generated from it (`npm run contract:generate`) and CI fails if they are stale. Compile-time checks keep the generated currency, side, order-type and order-issue enums identical to the domain's.
- **Same rules, two languages, one set of cases.** Money, currency conversion (100 GBp = 1 GBP), rounding, fees, order pricing, order validation and buying power exist in TypeScript (to inform) and in Java (to decide). Both run every case in [`contracts/finance/reference-cases.json`](contracts/finance/reference-cases.json): change a rule on one side only and CI fails. Java money is `BigDecimal`, never `double`. See [`docs/learn/02-contract-and-shared-rules.md`](docs/learn/02-contract-and-shared-rules.md).
- **Two-phase order with a single-use preview.** The bank prices and stores a preview; only its opaque id travels in the URL; confirming locks that preview, re-validates price, cash, position and market (a move against the client beyond 1 % refuses) and uses it once — a double click or a second tab gets "already placed" with the same reference. Open buys reserve cash. See [`docs/learn/04-two-phase-order-and-single-use-ids.md`](docs/learn/04-two-phase-order-and-single-use-ids.md).
- **Sign-in through the BFF; each industry has its own session.** The browser never holds an access or refresh token (the ID token reaches it only as `id_token_hint`, to sign out at the provider). `finance-bff` runs the OIDC authorization code flow with PKCE as a confidential client and keeps the tokens in a server-side session stored in PostgreSQL (so any replica can serve any user). The browser only gets `FINANCE_SESSION`: HttpOnly, Secure, SameSite=Lax, sent only to `/api/finance`. Every change needs finance's CSRF token (`FINANCE_XSRF` cookie → `X-FINANCE-XSRF` header). The session belongs to `finance-shell` (level 2), not to the root shell: `libs/finance/security` is tagged so Sheriff keeps it out of the root shell (with its provoked violation), and its service is never a root (global) instance. A session lasts at most 8 h however active the user is, and a preview never outlives it; both are tested over real HTTP with a real session. A user only ever sees their own previews (tested). See [`docs/learn/05-bff-auth-oidc-and-csrf.md`](docs/learn/05-bff-auth-oidc-and-csrf.md).
- **On Kubernetes with Helm: one entry, blue/green, run-time flags.** `deploy/helm/angular-lab` deploys the same images everywhere (nothing environment-specific is baked in). An edge nginx gives the three apps, the API and (dev/CI) the sign-in one origin; each remote lives under `/remotes/<name>/`, and the host manifests and feature flags come from ConfigMaps read at run time. `finance-bff` runs blue/green (two Deployments, one Service whose selector is the switch; sessions are in PostgreSQL, so switching signs nobody out). CI installs the chart on a kind cluster in every PR, switches colours and flips a flag without restarting a pod. See [`docs/learn/08-kubernetes-helm-blue-green-and-flags.md`](docs/learn/08-kubernetes-helm-blue-green-and-flags.md).
- **End-to-end tests against the assembled system.** Playwright runs in CI against the three federated apps and the real server with fault injection; it caught an injector-scope bug that component tests could not see.
- **Develop without the cloud.** `docker compose` runs PostgreSQL, Keycloak (the OIDC provider locally and in CI; Microsoft Entra ID plays that role in Azure) and the BFF. The server image carries no configuration, so the same image runs everywhere. Every error leaves the server as RFC 9457 Problem Details, including the security layer's 401 and 403.
- **Modern Angular only.** Standalone, zoneless, OnPush, signals, signal inputs, built-in control flow, `inject()`.

## Run it

Requirements: Node 22.22.3+ or 24.15+ (CI uses 24), Docker, and Java 25 only if you want to run the server's tests outside Docker.

```bash
npm install
npm run stack:up   # docker compose: PostgreSQL, Keycloak (localhost:8180) and finance-bff (localhost:8080)
npm start          # serves shell (4200), finance-shell (4201) and finance-banking (4202)
# or both at once: npm run start:all
```

All three dev servers proxy `/api/finance` to `finance-bff` (`proxy.conf.json`): `curl localhost:4200/api/finance/health`. Start the stack with `npm run stack:demo` instead to turn on the server's `faults` profile; then `http://localhost:4200/finance/banking?scenario=rejected:market-closed` (or `server-error`, `slow`, `empty`, `requires-consent`…) shows each failure path. `npm run stack:down` stops the stack.

Open http://localhost:4200 and go to **Finance → Banking**. Finance asks you to sign in (local Keycloak): demo users `ana` / `ana-demo` and `ben` / `ben-demo`, each with their own cash and positions. They exist only in the local/CI realm ([`infra/keycloak/lab-realm.json`](infra/keycloak/lab-realm.json)); nothing there is a real secret. Each micro-frontend can also run alone: `npx ng serve finance-banking`.

```bash
npm test           # domain rules + component tests (Vitest)
npm run build      # builds the three apps
npm run server:test  # finance-bff: compile, unit, web and architecture tests (Maven wrapper)
```

## Repository layout

```
projects/
  shell/              level 1
  finance-shell/      level 2 — exposes ./routes, hosts finance products
  finance-banking/    level 3 — exposes ./routes
libs/
  finance/domain/       money, orders, buying power (pure TypeScript + tests)
  finance/data-access/  API client for /api/finance; contract types generated from OpenAPI
  shared/ui/          remote loading, error card, design tokens
contracts/finance/     OpenAPI contract (from the server) and shared reference cases (both domains run them)
server/
  finance-bff/        Java BFF (Spring Boot): api · application · domain · infrastructure
infra/keycloak/       local/CI identity provider realm (demo users only)
docs/learn/           one short study sheet per concept introduced
.claude/agents/       spec-writer, implementer, reviewer, tester (from the factory)
.factory/             pinned copy of the factory (main at 84c2cc5): house rules, workflow, knowledge, hooks, sensors
docs/domain/          finance rules the agents read (project knowledge, not factory knowledge)
specs/                one spec per feature, written before the code
```

## Roadmap

**v1 — finish `finance-banking` as micro-frontends**

- [x] Three-level federation: shell → finance-shell → finance-banking, with fail-soft loading
- [x] Finance domain: money, currency conversion, order validation, buying-power warning
- [x] ~~Mock API in the browser~~ → replaced by the real server; failure scenarios are provoked on the server (`faults` profile) — try `?scenario=server-error` locally
- [x] Server skeleton: Java BFF with layered architecture, Problem Details, local stack with PostgreSQL and Keycloak, dev proxy
- [x] Banking data moves to the server: PostgreSQL, simulated core bank behind a port, fault injection on the server; mock API removed
- [x] One contract (OpenAPI → generated TypeScript) and shared reference cases run by both domains
- [x] Banking: review and confirmation with a server-side, single-use preview (resume prompt, consent step, re-validation, cash reservations) — feature 2 through the factory's full flow, 42 E2E tests against the real stack
- [x] Sign-in: OIDC (code flow + PKCE) in the BFF, server-side session in PostgreSQL, CSRF, a session per industry held by `finance-shell`; Keycloak locally and in CI (Entra ID in Azure: pending)
- [x] Banking: order list, detail, modify and cancel (feature 3 through the factory's full flow); the simulated core bank executes orders; fees follow what executes
- [x] Routes and menu from each host's manifest; the factory's smoke test of the three levels runs in CI (every level loads, one copy of Angular, each nested level fails soft)
- [ ] Playwright E2E per acceptance criterion; CI preview deploys with a public URL

**v2 — the same money flow, measured**

- [ ] **Agentic UI variant of the buy/sell flow**: the client asks for the order in plain language, an agent fills the ticket, and the app stops for explicit human confirmation before anything is sent. Same domain rules, different interaction; both versions live side by side.
- [ ] **Modular monolith vs federation, measured**: the same code assembled as a modular monolith and compared with tools, not opinions — initial JS, LCP, time to interactive, first navigation to banking, duplicated dependencies, build and CI time, dev start-up, deliberately introduced inconsistencies (library versions, design tokens) and failure modes (a remote down, independent deploys). Report with numbers in this README.
- [ ] `finance-crypto` (level 3) — then the next industry, chosen by demand

## License

MIT
