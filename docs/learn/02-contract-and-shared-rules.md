# 02 — One contract and shared rules

_Phase 2 of the server. Versions checked on 2026-12-01: springdoc-openapi 3.1.1, openapi-typescript 7.13.0 (peer range still says TypeScript 5; pinned to the workspace's TypeScript with an npm `overrides` entry)._

## Piece → concept → why it is here → alternative

| Piece | Concept | Why it is here | Alternative (and when you would choose it) |
|---|---|---|---|
| springdoc + `@Schema(requiredMode = REQUIRED)` on the DTOs | **Code-first OpenAPI**: the server's code is the source of the contract | The server is the one that decides; its code is what actually runs. `REQUIRED` matters: without it every generated TypeScript field would be optional | **Design-first** (write `openapi.yaml`, generate server stubs) — better when several teams must agree on an API before anyone codes it |
| `contracts/finance/openapi.json` + `OpenApiContractTest` | **Committed contract with a drift test** | A contract change shows up as a reviewable diff in the PR, and the build fails if code and file disagree | Fetch the spec from a running server at build time — no committed file, but no diff to review and builds depend on a running server |
| `npm run contract:generate` → `generated/finance-api.ts`; `contract:check` in CI | **Generated client types** | The frontend can't drift from the server: rename a field in Java and the Angular build fails | Hand-written interfaces (what the lab had) — fine for a prototype, silent drift later |
| Single-value enums (`outcome: ok`) | **Discriminated union on the wire** | Generates `{ outcome: 'ok', … } \| { outcome: 'rejected', … }`, so `if (res.outcome === 'ok')` narrows the type in TypeScript | Jackson polymorphic type info with an OpenAPI `discriminator` — more magic, generator output less predictable |
| `ContractChecks` in `contract.ts` | **Compile-time assertions** | The generated `Currency`, `OrderSide`, `OrderType` must equal the domain's; if the server adds a currency, the build says where | Trust both lists to stay in sync |
| `contracts/finance/reference-cases.json` | **Shared reference cases** (golden examples, table-driven tests) | The same rule lives in TypeScript (to inform the client) and Java (to decide). One data file, run by Vitest and by JUnit, is the single definition of "correct" | Share code (same language on both sides, e.g. a TypeScript server) — not possible with a Java server; or let them diverge and find out in production |
| Decimal values as strings in the cases | **Exact decimals** | `"2.675"` is exact; a JSON number goes through binary floating point. The case "a fee binary floats get wrong without care" exists to catch that | Numbers — simpler, hides exactly the bugs these cases are for |
| `Money(BigDecimal, Currency)` in Java | **Money as an exact decimal + currency** | `0.1 + 0.2 != 0.3` in `double`. `BigDecimal` with explicit `RoundingMode.HALF_UP` and a currency type that knows GBp ≠ GBP | Long in minor units (cents) — fast and exact, awkward with pence-quoted instruments and FX |
| Price issues → `rejected: invalid-price`; quantity issues → 400 | **Business rejection vs malformed request** | A rejection is an outcome the UI explains; a 400 means the client sent something it should have blocked itself | Everything as 400 — the UI can't tell "your order was refused" from "the app has a bug" |
| In-memory adapters behind `ReferenceDataPort` / `PreviewStorePort` (phase 2 only) | **Ports let you go step by step** | The contract was complete before the database existed; phase 3 swapped the adapters for PostgreSQL without touching use cases or controllers | Build persistence first — the contract would wait for the database |

## Where it is in the code

- `server/finance-bff/src/main/java/dev/horizoncode/financebff/domain/{money,order,catalog}` — the Java rules
- `server/finance-bff/src/main/java/dev/horizoncode/financebff/api/` — DTOs, `FinanceController`, `OpenApiConfig`
- `server/finance-bff/src/test/java/.../domain/ReferenceCasesTest.java` and `libs/finance/domain/src/reference-cases.spec.ts` — the two runners
- `server/finance-bff/src/test/java/.../api/OpenApiContractTest.java`, `libs/finance/data-access/src/contract.ts`

## See it work

```bash
npm run test:domain                        # TypeScript runs the shared cases
npm run server:test                        # Java runs the same cases + the contract drift test
npm run contract:check                     # generated types are up to date
curl localhost:4200/api/finance/openapi.json   # with the stack running
```

After changing the API on purpose: `cd server/finance-bff && ./mvnw test -Dtest=OpenApiContractTest -Dcontract.write=true && cd ../.. && npm run contract:generate`, and commit both files.

## Three interview questions

1. **"Your frontend and backend validate the same rules. How do you keep them from diverging?"**
   One set of reference cases in a data file — inputs and expected results — that both test suites execute: Vitest for the TypeScript domain, JUnit for the Java domain. Change the fee on one side only and CI goes red. I proved it by doing exactly that.

2. **"Why generate TypeScript types from OpenAPI instead of writing interfaces?"**
   Because hand-written interfaces drift silently. Here the chain is checked twice: a server test fails if the committed OpenAPI no longer matches the code, and CI fails if the generated TypeScript is stale. A renamed field becomes a compile error in Angular, not a bug report.

3. **"Why BigDecimal? Why are decimals strings in your test data?"**
   Binary floating point can't represent most decimal fractions, so `2.675` rounds to `2.67` in many languages. Money needs exact decimals and an explicit rounding mode. The test data carries strings so it doesn't introduce the very error it's testing for — one case, a fee of 2.675, exists precisely to catch that.
