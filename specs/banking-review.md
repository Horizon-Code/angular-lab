# Spec: banking — order review with server validation

Status: approved (scope and acceptance criteria approved by the repo owner's standing delegation, 2026-11-09) · slice 1 delivered · slice 2 specified in [banking-review-server-preview](banking-review-server-preview.md)
Owner: Rubén Pasamar
Related: [docs/domain/finance-orders.md](../docs/domain/finance-orders.md) (journey shape, rules 1–7, backend outcomes) · slice 2: [banking-review-server-preview](banking-review-server-preview.md)

> **Slice 2 (review and confirmation) is specified in [banking-review-server-preview.md](banking-review-server-preview.md)**, with a server-side preview, an opaque preview id in the URL, single-use confirmation, expiry, resuming and re-validation. It keeps AC-5 – AC-12 below with the same numbers and intent, made precise, and adds AC-13 – AC-29. Where the two differ (API contract, scenarios, review and confirmation states), the slice-2 spec wins.

## Goal

As a client placing a buy or sell order, I see what the bank will actually do with my order — total, fees, exchange rate, any document I must accept — and I confirm it knowing the bank has validated it, so I never submit an order blind or get a surprise afterwards.

## Glossary

| Term | Meaning |
|---|---|
| Ticket | The form where the client chooses instrument, side, order type, quantity and price. |
| Preview | The bank's validation of a draft order before it is placed: estimated total, fees, FX rate and outcome. Nothing is placed yet. |
| Review step | The screen that shows the preview and asks for confirmation. |
| KID | Key Information Document: a short product document the client must accept before buying certain products (e.g. some ETFs). |
| Buying power | Cash available to buy in the cash account's currency, after pending orders. |
| Scenario | A named failure the server can be asked to produce (e.g. `rejected:market-closed`) with its `faults` profile, for tests and demos. (Until 1 Dec 2026 this was a mock API in the browser.) |

## Business rules

| ID | Rule | Frontend informs / backend decides |
|---|---|---|
| BR-1 | Instruments, the cash account and exchange rates come from the API. The ticket never uses hard-coded data. | — |
| BR-2 | The ticket's own checks (whole quantity, tick size, available position) block review; the buying-power check only warns (domain rules 1, 3, 4). | Informs; backend decides at preview |
| BR-3 | "Review order" asks the bank for a preview. The preview's outcome is final: an order the client-side check warned about can be accepted, and an order that passed every client check can be rejected. | Backend decides |
| BR-4 | Totals, fees and buying power are compared and shown in the cash account's currency; when the instrument trades in another currency, the review shows the exchange rate used (domain rule 2). | Backend decides the rate |
| BR-5 | If the preview says a KID must be accepted, the review shows a consent step and "Confirm order" stays disabled until the client accepts it. If no consent is required, the step does not appear and is not counted in the step indicator (domain rule 7). | Backend decides whether consent is required |
| BR-6 | A rejection is shown with the bank's reason in plain language and a way back to the ticket with the client's entries kept. | Backend decides |
| BR-7 | A server or network error is shown as an error with retry, never as an empty list or a silent no-op (domain rule 6). Retrying a confirmation must not place the order twice: the confirmation carries the preview's id. | — |
| BR-8 | After confirmation the client sees the order reference and status. | Backend decides |

## API contract

All endpoints live under `/api/finance`, served by `finance-bff` (Java). The authoritative contract is the generated OpenAPI document `contracts/finance/openapi.json`; this table is the readable summary as of slice 1. (Slice 1 shipped with a mock API in the browser; phase 3 of the server replaced it.) **Slice 2 changes it** (previews stored on the server, new endpoints, 409/410): see [the slice-2 API contract](banking-review-server-preview.md#api-contract).

| Method and path | Response |
|---|---|
| `GET /instruments` | `Instrument[]` — symbol, name, last price, trading currency, tick size, held quantity |
| `GET /cash-account` | `CashAccount` — id, name, available `Money` |
| `GET /rates` | `RateTable` |
| `POST /orders/preview` | `{ outcome: 'ok', previewId, estimatedTotal, fees, fxRate?, consentRequired }` or `{ outcome: 'rejected', reason }` |
| `POST /orders` (with `previewId`) | `{ outcome: 'accepted', orderId, status }` or `{ outcome: 'rejected', reason }` |

Rejection reasons: `insufficient-funds`, `market-closed`, `invalid-price`, `position-exceeded`.

Scenarios (selected with `?scenario=<name>` in the URL; default `accepted`; slice 2 adds more):

| Scenario | Effect |
|---|---|
| `accepted` | Every call succeeds; preview needs no consent. |
| `requires-consent` | Preview succeeds with `consentRequired: true`. |
| `rejected:insufficient-funds`, `rejected:market-closed`, `rejected:invalid-price`, `rejected:position-exceeded` | Preview returns that rejection. |
| `server-error` | Every call answers HTTP 500. |
| `network-error` | Every call fails without a response. (Since the server replaced the mock, a network error is provoked only in the browser, e.g. Playwright `route.abort()`.) |
| `slow` | Every call answers after ~1.5 s. |
| `empty` | `GET /instruments` returns an empty list. |

## States

| View | Loading | Error | Empty | Data |
|---|---|---|---|---|
| Ticket | "Loading instruments and your cash account…" | "We couldn't load your instruments and cash account." + **Try again** | "There are no instruments available to trade right now." | The ticket form |
| Review | "Checking your order with the bank…" | "We couldn't check your order with the bank." + **Try again** + **Back to ticket** | — | Total, fees, FX rate if any, consent if required, **Confirm order** |
| Rejection | — | — | — | Reason in plain language + **Back to ticket** (entries kept) |
| Confirmation | "Placing your order…" | "We couldn't confirm whether your order was placed." + **Try again** (same preview id) | — | "Order placed" + reference and status |

Slice 2 completes the review, documents, resume and confirmation states: see [the slice-2 states](banking-review-server-preview.md#states).

## Acceptance criteria

**Ticket loads from the API**
- **AC-1** — Given the API is slow, when the ticket opens, then "Loading instruments and your cash account…" is shown and no form fields are shown yet.
- **AC-2** — Given the API answers, when the ticket opens, then the instruments, the cash account balance and the estimate come from the API.
- **AC-3** — Given the API fails (server or network error), when the ticket opens, then an error with **Try again** is shown, not an empty ticket; and when the client presses **Try again** and the API now answers, the ticket appears.
- **AC-4** — Given the API returns no instruments, when the ticket opens, then "There are no instruments available to trade right now." is shown.

**Review** *(slice 2: made precise in [banking-review-server-preview](banking-review-server-preview.md#acceptance-criteria) under the same numbers)*
- **AC-5** — Given a valid draft, when the client presses **Review order**, then "Checking your order with the bank…" is shown and then the review with total, fees and, for an instrument in another currency, the exchange rate.
- **AC-6** — Given the client-side buying-power check warned, when the client reviews and the bank accepts the preview, then the review is shown normally (the warning did not block).
- **AC-7** — Given the preview requires consent, when the review is shown, then a KID consent checkbox is shown, the step indicator counts the consent step, and **Confirm order** is disabled until it is ticked.
- **AC-8** — Given the preview needs no consent, then no consent step is shown or counted.
- **AC-9** — Given the preview is rejected (each of the four reasons), then the reason is shown in plain language and **Back to ticket** returns to the ticket with the client's entries kept.
- **AC-10** — Given the preview fails with a server or network error, then an error with **Try again** and **Back to ticket** is shown.

**Confirmation** *(slice 2, same note)*
- **AC-11** — Given an accepted preview, when the client presses **Confirm order**, then "Order placed" is shown with the order reference and status.
- **AC-12** — Given the confirmation call fails, when the client presses **Try again**, then the request is sent again with the same preview id.

## Tasks

Delivered in two slices. Slice 1 (T-1 – T-3) is delivered; slice 2 is specified in [banking-review-server-preview](banking-review-server-preview.md#tasks), whose T-6 – T-11 replace T-4 and T-5.

| ID | Task | Boundary | Covers |
|---|---|---|---|
| T-1 | Contract types and API client for the five endpoints | `libs/finance/data-access` | BR-1, contract |
| T-2 | ~~Mock API in the browser~~ — superseded: scenarios are provoked on the server (`faults` profile) | `server/finance-bff` | Scenarios |
| T-3 | Ticket loads instruments, cash account and rates from the API, with loading, error with retry and empty states | `projects/finance-banking` | AC-1 – AC-4 |
| T-4 | ~~Review step~~ — moved to slice 2 spec (T-9) | — | AC-5 – AC-10 |
| T-5 | ~~Confirmation with preview id and retry~~ — moved to slice 2 spec (T-10) | — | AC-11 – AC-12 |

## Out of scope

- The order list (modify / cancel): next spec.
- Real backend, authentication, real prices.
- Playwright E2E: arrives with the CI preview (week of 30 Nov); until then acceptance criteria are covered by component tests that answer HTTP calls with Angular's `HttpTestingController`.

## Open questions

- (none)
