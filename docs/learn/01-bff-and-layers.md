# 01 — The BFF and its layers

_Phase 1 of the server. Versions checked on 2026-12-01 on the official sites, and resolved by the CI build: Java 25 (LTS), Spring Boot 4.2.0, Maven 3.9.16, ArchUnit 1.4.2, Keycloak 26.8.2, PostgreSQL 18._

## Piece → concept → why it is here → alternative

| Piece | Concept | Why it is here | Alternative (and when you would choose it) |
|---|---|---|---|
| `server/finance-bff` | **Backend for frontend (BFF)**: a server owned by the web team that speaks the browser's language and hides the systems behind it | The browser never talks to the "bank" directly. The BFF validates, prices and authorises every order, keeps OIDC tokens out of the browser (phase 5) and gives the frontend one stable contract | A generic public API shared by web, mobile and partners — when several clients need exactly the same thing and no client-specific shaping is needed |
| `api` · `application` · `domain` · `infrastructure` | **Hexagonal (ports and adapters), light**: use cases in the middle, adapters at the edges | Business rules can be tested without Spring, HTTP or a database; adapters (web, persistence, the simulated core bank) can be swapped | Classic "controller → service → repository" layering — fine for CRUD; it lets framework and SQL concerns leak into rules, which hurts once rules matter (money) |
| `BuildInfoPort` + `SpringBuildInfoAdapter` | **Port**: an interface the application owns; **adapter**: the infrastructure class that implements it | Shows the direction of dependencies on the smallest possible example: the use case depends on an interface, never on Spring's `BuildProperties` | Inject the framework class directly — acceptable for glue code, but then the use case can't be tested or reused without Spring |
| `LayerRules` + `LayerRulesTest` (ArchUnit) | **Architecture as an executable test** | Same idea as Sheriff in the frontend: a boundary that is only written in a wiki is broken by the third PR | Java modules (JPMS) or one Maven module per layer — stronger, but heavier to work with in a small service |
| `LayerRulesProvokedTest` + `src/test/java/fixtures/archviolation` | **Provoked test**: run each rule against code that breaks it on purpose | A rule that never fails proves nothing; this catches a rule that was loosened until it stopped catching anything | Trust the rule (most teams do) — you find out it was too permissive in a code review, or never |
| `ProblemDetailsAdvice` (extends `ResponseEntityExceptionHandler`) | **RFC 9457 Problem Details** (`application/problem+json`) | One error shape for every error raised in the MVC layer (filter-level errors go through `/error`; covered in phase 5); the frontend shows a message without parsing ad-hoc bodies; 500s never leak stack traces or exception messages | A custom error envelope — only if a client already depends on one |
| `management.server.port: 8081` | **Probes on a separate port** | Liveness/readiness for Kubernetes (phase 9) without exposing actuator through the public ingress | Same port with path rules in the ingress — one less port, one more thing to get wrong |
| `server.shutdown: graceful` | **Graceful shutdown (draining)** | During a deploy the pod finishes in-flight requests before it stops | Hard stop — requests in flight fail during every deploy |
| `Dockerfile` (multi-stage, non-root, no config inside) | **Build once, deploy many** | The same image runs locally, in CI, in kind and in Azure; only env vars change | One image per environment — config drift and "works in staging" |
| `docker-compose.yml` | **Local stack**: PostgreSQL + Keycloak (OIDC) + finance-bff | Develop without Azure: Keycloak plays Entra ID locally and in CI | Shared dev environment in the cloud — costs money and blocks offline work |
| `proxy.conf.json` in the three apps | **Dev proxy, one origin** | The browser sees one origin (`localhost:4200`), as it will in production; that is required for the `HttpOnly` session cookie in phase 5 and avoids CORS entirely | CORS on the server — works, but the cookie-based session would need `SameSite=None` and more care |

## Where it is in the code

- `server/finance-bff/src/main/java/dev/horizoncode/financebff/` — the four layers
- `server/finance-bff/src/test/java/dev/horizoncode/financebff/architecture/` — layer rules and provoked tests
- `server/finance-bff/src/main/resources/application.yml` — ports, problem details, graceful shutdown
- `docker-compose.yml`, `infra/keycloak/lab-realm.json`, `proxy.conf.json`
- `.github/workflows/ci.yml` — jobs `server` and `stack-smoke`

## See it work

```bash
docker compose up -d --build --wait && npx ng serve shell
curl http://localhost:4200/api/finance/health
# {"status":"UP","service":"finance-bff","version":"0.1.0"}
```

## Three interview questions

1. **"Why a BFF and not call the bank's API from Angular?"**
   Three reasons. Security: tokens stay on the server and the browser only carries an `HttpOnly` cookie, so XSS can't steal them. Authority: the frontend informs, the server decides — prices, balances and limits are re-checked on the server, because anything in the browser can be changed. Shape: the BFF gives the web exactly the contract it needs and absorbs changes in the systems behind it.

2. **"How do you stop a layered architecture from eroding?"**
   Make it a test. Here ArchUnit checks that the domain depends only on the JDK and that dependencies only point inwards; it runs in CI on every PR. And I test the test: a fixture package breaks each rule on purpose and the build fails if a rule stops catching it. Same pattern as Sheriff on the frontend.

3. **"What do you put in the domain layer, and what not?"**
   Business rules only: types, validations, calculations — money, order validation, fees. No Spring, no HTTP, no persistence annotations. Application rules (use-case orchestration, transactions) sit in `application`; translation to HTTP and SQL sits in the adapters. The payoff is that the rules that move money are plain Java tested in milliseconds.
