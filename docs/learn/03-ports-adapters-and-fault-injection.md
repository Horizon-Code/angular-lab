# 03 — Ports, adapters and fault injection

_Phase 3 of the server. Versions checked on 2026-12-01: PostgreSQL 18, Flyway and Testcontainers as managed by Spring Boot 4.2.0 (Testcontainers 2.x artifact names: `testcontainers-postgresql`, `testcontainers-junit-jupiter`)._

## Piece → concept → why it is here → alternative

| Piece | Concept | Why it is here | Alternative (and when you would choose it) |
|---|---|---|---|
| `CoreBankingGateway` + `SimulatedCoreBanking` | **Port to an external system, with a stand-in adapter** | A BFF in a bank talks to systems it doesn't own. The core bank doesn't exist here, so a deterministic adapter replaces it behind an interface — and the docs say so plainly | A fake HTTP server (WireMock) for the core bank — better when the real system's protocol is known and you want to test the HTTP client too |
| `idempotencyKey` on `place(...)` | **Idempotency key** | If the call to the core bank is retried (timeout, double click), the bank can recognise it and place nothing new | Rely on the client never retrying — it will |
| `client_order.preview_id UNIQUE` + `ON CONFLICT DO NOTHING` | **Let the database enforce "at most once"** | Two concurrent confirmations race on a unique constraint; one wins and both read back the same order. Tested with two threads | A lock in Java (`synchronized`, a map) — breaks as soon as there are two server instances |
| `JdbcReferenceData`, `JdbcPreviewStore` (Spring `JdbcClient`) | **Plain SQL behind a port** | The queries are few and specific (e.g. "held minus open sells"); SQL keeps them visible and reviewable | JPA/Hibernate — worth it with a large, rich object model; adds a mapping layer to learn and debug |
| `V1__finance_schema.sql`, `V2__demo_data.sql` (Flyway) | **Versioned migrations** | The schema changes with the code, in order, the same way on every environment | `ddl-auto` / hand-run scripts — fine for a throwaway prototype, dangerous with real data |
| `NUMERIC(19, 2/6)` columns | **Exact decimals in the database** | Same reason as `BigDecimal`: money must not pass through floating point anywhere | `DOUBLE PRECISION` — never for money |
| `CurrentClientPort` + every query `WHERE client_id = :client` | **Ownership on every read** | A preview id in the URL is not a permission: the server checks the owner. Tested: another client gets "not found" | Check ownership in the controller only — one forgotten endpoint leaks data |
| `@IntegrationTest` + `TestcontainersConfiguration` (`@ServiceConnection`) | **Integration tests against the real database** | Same PostgreSQL major version as docker-compose, started by the tests; no in-memory H2 that behaves differently | H2 in PostgreSQL mode — faster, but `ON CONFLICT`, `GREATEST`, partial indexes… differ |
| `faults` profile: `FaultInjectionFilter` + decorators (`FaultInjectingCoreBanking`, `FaultInjectingReferenceData`) | **Fault injection as a separate, opt-in layer** | Failure paths must be provokable for tests and demos, but production code has zero `if (scenario)` branches: the profile adds a filter and two `@Primary` decorators | A mock API in the browser (what the lab had) — failures never touch the real server; or chaos tooling at the network layer — better for resilience testing of a whole system |
| `FaultInjectionDisabledTest` | **Prove the dangerous switch is off** | The header must be ignored when the profile is off, which is the default and production | Trust configuration — until a demo flag ships to production |
| `HttpTestingController` in component tests | **Tests own their HTTP answers** | Each test says exactly what the server answered (body, status, network error); nothing simulated ships in the product | A mock interceptor in the product — convenient, but it's product code that must never run in production |
| `forwardLabScenario` interceptor | **Demo switch, server decides** | `?scenario=` is only forwarded as a header; the server honours it only with `faults` on | Keep the `?scenario=` logic in the browser — then the failure isn't real |

## Where it is in the code

- `server/finance-bff/src/main/java/dev/horizoncode/financebff/application/CoreBankingGateway.java`, `CurrentClientPort.java`
- `server/finance-bff/src/main/java/dev/horizoncode/financebff/infrastructure/{persistence,corebank,faults,client}/`
- `server/finance-bff/src/main/resources/db/migration/`
- `server/finance-bff/src/test/java/dev/horizoncode/financebff/{support,infrastructure}/`, `api/FaultInjection*Test.java`
- `projects/finance-banking/src/app/ticket-page.spec.ts`, `libs/finance/data-access/src/lab-scenario.interceptor.ts`

## See it work

```bash
npm run stack:demo && npm start
# open http://localhost:4200/finance/banking?scenario=server-error   → error card with Try again
# open http://localhost:4200/finance/banking?scenario=empty          → "no instruments"
curl -H 'X-Lab-Scenario: rejected:market-closed' -H 'Content-Type: application/json' \
  -d '{"symbol":"VWCE","side":"buy","type":"market","quantity":1,"cashAccountId":"cash-eur-1"}' \
  localhost:4200/api/finance/orders/preview
```

## Three interview questions

1. **"How do you test failure paths against a real backend without polluting production code?"**
   Fault injection as an opt-in layer: a Spring profile adds a servlet filter (500s, slowness) and decorators around the core-bank and reference-data ports (rejections, consent, empty lists). The production beans have no scenario logic at all. A test runs without the profile and proves the header is ignored.

2. **"A user double-clicks Confirm. How do you guarantee one order?"**
   The preview id is the idempotency key all the way down: it's sent to the core bank as an idempotency key, and the orders table has a unique constraint on it, so `INSERT … ON CONFLICT DO NOTHING` lets one insert win and both requests read back the same order. A Java lock wouldn't survive two server instances; the database constraint does. There's a two-thread test for it.

3. **"Why plain SQL instead of JPA?"**
   A BFF has a handful of specific queries — "what can this client sell" is position minus open sell orders. With `JdbcClient` that query is visible in one place and reviewable. JPA pays off with a rich domain model persisted as aggregates; here it would add a mapping layer without removing complexity. The port means I can change my mind without touching use cases.
