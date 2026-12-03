# 04 — Two-phase order and single-use ids

_Feature 2 of the lab (spec [`banking-review-server-preview`](../../specs/banking-review-server-preview.md)), built end to end through the factory's flow: spec-writer → approval → implementer → reviewer → tester. Versions: as in sheets 01–03, plus `@playwright/test` 1.65.2._

## Piece → concept → why it is here → alternative

| Piece | Concept | Why it is here | Alternative (and when you would choose it) |
|---|---|---|---|
| `POST /orders/previews` then `POST /orders {previewId}` | **Two-phase command**: the bank prices and stores a preview; the client confirms that exact preview | The client signs what it saw. Fees, FX and totals come from the server, never from the browser | One-shot "place order" with client-side estimates — simpler, but the client confirms numbers the bank never committed to |
| Opaque `pv_…` id in the URL, 128 random bits | **Reference, not state, in the URL** | Reload, back, a second tab: every step re-reads the preview from the server by id. Nothing sensitive or forgeable travels in the URL | Draft in the URL or in browser storage — survives reloads too, but can be edited, leaks into history, and goes stale |
| `order_preview` row locked `FOR UPDATE`, then read by a new statement | **Single use under concurrency** | A double click or two tabs confirm the same id: one transaction wins, the other waits and then sees "already used". The second read avoids a PostgreSQL subtlety (a waiting `JOIN … FOR UPDATE` re-checks only the locked row) | Idempotency key only (same answer twice) — fine when replaying is harmless; here the business rule is "single use", and 409 replays the first outcome instead |
| 404 / 409 / 410 for a preview id | **Status codes as states**: not found (or not yours) · already used · expired | The app can say exactly what happened and restore the draft on 409/410; 404 for "someone else's" prevents probing | One generic error — the UI can't tell "expired, try again" from "already placed" |
| Re-validation at confirm; tolerance 1 % against the client | **The server decides at the last moment** | Price, cash, position and market can change between review and confirm. A move against the client beyond 1 % refuses; ordinary market moves don't (0.1 % was tried and rejected as too fragile) | Trust the preview until it expires — faster, but the bank would place orders on stale numbers |
| `expires_at` by order type, capped at session close | **Time-boxed state** | Market previews live 3 minutes (2–5 configurable), limit/stop until the session closes; nothing outlives the session | No expiry — previews pile up and confirmations act on old prices |
| Open buys reserve cash (`available` = buying power) | **Reservation** | Several open buys can't spend the same money | Check cash only at execution — the client gets surprises later |
| Resume prompt (Continue / Discard), never automatic | **Explicit recovery** | Coming back finds the pending order and asks; nothing is resumed or thrown away silently | Auto-resume — convenient until it confirms something the client forgot |
| `FinanceApi` provided in banking's routes, not `providedIn: 'root'` | **Injector scope under micro-frontends** | Under the federated host, `root` is the shell's injector: a root service would use the shell's HttpClient, without banking's interceptors (15 s timeout, scenario header). The first E2E run caught exactly that | Root services — fine in a single app; wrong for a product's backend wiring inside a host |
| Playwright E2E against the real stack in CI | **Test the assembled system** | Component tests had one HttpClient and missed the injector bug; only the real federation + server showed it | Component tests only — fast, but they can't see composition bugs |

## Where it is in the code

- Server: `server/finance-bff/src/main/java/dev/horizoncode/financebff/application/{PreviewOrder,PlaceOrder,ManagePreviews,PreviewAccess,OrderChecks}.java`, `domain/order/PreviewPolicy.java`, `infrastructure/persistence/JdbcPreviewStore.java`, `db/migration/V3__single_use_previews.sql`
- Frontend: `projects/finance-banking/src/app/{ticket-page,review-page,order-flow,order.routes,remote.routes}.ts`, `libs/finance/data-access/src/{finance-api,preview-outcomes,request-timeout.interceptor,lab-scenario.interceptor}.ts`, `libs/shared/ui/src/button.ts`
- Tests: `server/.../api/PreviewLifecycleTest.java` (concurrency, expiry, tolerance, reservations), `projects/finance-banking/src/app/*.spec.ts` (one per acceptance criterion), `e2e/*.e2e.ts` (42 tests against the stack)

## See it work

```bash
npm run stack:demo && npm start
# http://localhost:4200/finance/banking → Review order → Confirm order
# open the review URL in a second tab and confirm there too → "This order has already been placed"
# http://localhost:4200/finance/banking?scenario=confirm-rejected:price-changed → the reason, and the draft back
npm run e2e   # with the stack running (fresh database)
```

## Three interview questions

1. **"How do you stop a double click or a second tab from placing two orders?"**
   The confirmation carries the preview's id, and the server locks that preview row in the same transaction that places the order. The first request places it; the second waits on the lock, then sees the preview is used and gets a 409 that replays the first outcome — same reference. The UI also disables the button while busy, but the guarantee is the database lock. There's a test with six concurrent confirmations: exactly one order.

2. **"What travels in the URL of the review step, and why?"**
   Only an opaque, random id. The state lives on the server; every step re-reads it. That makes reload, back, deep links and two tabs behave correctly, and nothing editable or sensitive is in the URL. Ownership is checked on every read, and someone else's id answers exactly like an unknown one.

3. **"Tell me about a bug your tests found."**
   Component tests were green, but the first end-to-end run against the real federated app showed that confirming never had our 15-second timeout. The API service was registered in the root injector, which under a micro-frontend host is the shell's — so it used the shell's HTTP client without our interceptors. I moved it to the product's route providers and added a test that reproduces the host/child injector shape.
