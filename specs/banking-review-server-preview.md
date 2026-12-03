# Spec: banking — order review and confirmation with a server-side preview (slice 2)

Status: approved (3 Dec 2026 — spec approval delegated; the two money rules BR-5 and BR-9 decided by Rubén)
Owner: Rubén Pasamar
Related: [banking-review](banking-review.md) (slice 1: contract and ticket loading, delivered; its AC-5 – AC-12 were approved for this slice and are kept here with the same numbers and intent) · [docs/domain/finance-orders.md](../docs/domain/finance-orders.md) (journey shape, rules 1–7, backend outcomes) · [docs/architecture-boundaries.md](../docs/architecture-boundaries.md)

## Goal

As a client placing a buy or sell order, I review exactly what the bank has priced and stored for me, can reload or come back to it later without losing it, and confirm it once, knowing the bank checks it again before placing it, so I never place an order twice or on stale numbers.

## Glossary

| Term | Meaning |
|---|---|
| Ticket | The form where the client chooses instrument, side, order type, quantity, price and cash account. |
| Draft | What the client typed in the ticket: instrument, side, order type, quantity, limit/stop price, cash account. |
| Preview | The bank's validated and priced version of a draft — estimated value, fees, estimated total, exchange rate, whether a document must be accepted — **stored on the server**. Nothing is placed yet and nothing is reserved. |
| Preview id | The opaque identifier the server gives a preview. It says nothing about the order; it is the only thing about the order that travels in the URL. |
| Pending preview | A preview of this client that is not expired, not used, not discarded and not replaced. A client has at most one. |
| Review step | The screen that shows a preview and leads to confirmation. |
| Documents step | The screen where the client accepts a document. Shown only when the preview says consent is required. |
| KID | Key Information Document: a short product document the client must accept before buying certain products (e.g. some ETFs). |
| Expiry | The moment after which a preview can no longer be confirmed. |
| Trading session | The period in which the instrument's market is open on a given day. |
| Re-validation | The server's check, at confirmation time, that price/cost, buying power, position and market hours still allow the order. |
| Single-use | A preview id can lead to at most one confirmation decision. Every later attempt gets the first decision back, never a second order. |
| Open order | A placed order not yet executed or cancelled. |
| Buying power | Cash available to buy, in the cash account's currency, after subtracting the cash reserved by open buy orders. |
| Reservation | Cash set aside for an open buy order: the order's estimated total (fees included) in the cash account's currency. |
| Problem Details | The standard error body (RFC 9457, `application/problem+json`) the server uses for errors. Business rejections are not errors. |
| Scenario | A named behaviour the server's `faults` profile produces when asked through the `X-Lab-Scenario` header (in the app: `?scenario=<name>`), for tests and demos. |

## Business rules

| ID | Rule | Frontend informs / backend decides |
|---|---|---|
| BR-1 | **Server-side preview.** "Review order" sends the draft to the server. The server validates it, prices it (estimated value, fees, estimated total, exchange rate when the instrument trades in another currency), stores it and returns a preview id. The review step's URL carries only that id — never the instrument, quantity, price, amounts or any other order data. | Backend decides |
| BR-2 | **Single-use confirmation.** "Confirm order" sends the preview id (and whether the document was accepted). The server confirms each preview at most once, atomically: two or more confirmations of the same id, at the same time or later, produce at most one order; every attempt after the first gets the first decision back (the order reference and status, or the rejection reason). | Backend decides |
| BR-3 | **Owner.** A preview belongs to the client who created it. For anyone else, every request about it (read, discard, confirm, pending check) answers as if it did not exist ("not found"), and gives no hint that it exists. | Backend decides |
| BR-4 | **Expiry.** Market orders: expiry configurable between 2 and 5 minutes after creation, **default 3 minutes**. Limit and stop orders: **default until the close of the instrument's current trading session**, configurable to a shorter limit. No preview ever outlives the instrument's current trading session, nor (once the finance sign-in exists) the client's sign-in session. The review shows the expiry time the server returned. The frontend does not disable confirmation by its own clock; the server decides whether the preview has expired. | Frontend informs; backend decides |
| BR-5 | **Re-validation before placing.** On confirmation the server re-checks, in the same atomic step as placing: price/cost, buying power, available position (for sells) and that the market is open. If something no longer allows the order, the confirmation is refused with a reason, the preview is used up (it cannot be confirmed again) and the client goes back to the ticket with the draft kept. **Price changed default:** refused when the re-priced estimated total (cash account currency, fees included) moves **against the client** by more than **1 %** of the previewed estimated total — higher for a buy (they pay more), lower for a sell (they receive less); a move in the client's favour never refuses (configurable; decided by Rubén on 3 Dec 2026: first 0.1 %, changed to 1 % because 0.1 % would refuse ordinary market moves). *(Money rule: reviewed and approved by Rubén, 3 Dec 2026.)* | Frontend informs; backend decides |
| BR-6 | **Resuming.** When the client opens the ticket, the app first asks the server whether there is a pending preview. If there is, the app shows an explicit prompt to **Continue** or **Discard** it; it never resumes or discards on its own, and the ticket is not shown until the client chooses. Continue opens the review step for that preview id (the server still re-validates at confirmation). Discard asks the server to delete it and then shows an empty ticket. Exception: when the client comes back to the ticket from the review of that same preview within the same visit (**Back to ticket** or the browser's back button), the ticket shows the preview's draft and no prompt. | Frontend informs; backend decides |
| BR-7 | **One pending preview per client.** Creating a new preview replaces the client's pending one; the replaced preview then answers "not found". | Backend decides |
| BR-8 | **Previews are not orders.** A preview never appears in an order list, never reserves cash and is never listed except through the pending check (BR-6). "Saved orders" are out of scope. | Backend decides |
| BR-9 | **Open buy orders reserve cash.** The buying power the server returns, and the ticket shows, excludes the reservations of the client's open buy orders. A reservation is released when the order executes (the cash is then debited) or is cancelled. *(Money rule: reviewed and approved by Rubén, 3 Dec 2026.)* | Backend decides; frontend shows the value as received |
| BR-10 | **Consent.** If the preview says consent is required, the documents step is shown, counted in the step indicator, and **Confirm order** stays disabled until the client ticks the acceptance. If not, the step does not appear and is not counted. Acceptance is not remembered across reloads: after a reload the client ticks it again. The server refuses a confirmation that requires consent and does not carry it (malformed request). | Backend decides whether consent is required |
| BR-11 | **Rejections, errors, confirmation.** A rejection (at preview or at confirmation) shows the reason in plain language and **Back to ticket**, which returns to the ticket with the draft kept. A server error, network failure or timeout shows an error with **Try again**, never an empty state or a silent no-op. Retrying a confirmation reuses the same preview id (BR-2 makes it safe). A successful confirmation shows the order reference and status. | Backend decides |
| BR-12 | **Timeout.** A request in this flow that gets no answer within **15 seconds** is treated as a network failure. | — |
| BR-13 | **Shared UI.** Every button in this flow, including **Try again**, comes from the shared UI library. (Checked in review, not by E2E.) | — |
| BR-14 | **Compare in the same currency.** Estimated value, fees, total and buying power are shown in the cash account's currency; when the instrument trades in another currency the review shows the exchange rate (domain rule 2). | Backend decides the rate |

## States

Money is shown as in slice 1 (amount with two decimals and the currency code, e.g. `1,650.20 EUR`). Times are shown as `HH:mm` in the browser's time zone.

| View | Loading | Error | Empty | Data |
|---|---|---|---|---|
| Ticket entry (pending check) | "Checking for an order in progress…" | "We couldn't check whether you have an order in progress." + **Try again** | No pending preview → the ticket (slice 1 states apply) | The resume prompt |
| Resume prompt | — | — | — | Heading "You have an order waiting for confirmation"; text "{Buy\|Sell} {quantity} {instrument name}, {market\|limit\|stop} order. Estimated total {estimated total}. Valid until {HH:mm}."; question "Do you want to continue with it or discard it?"; **Continue** · **Discard** |
| Discarding | "Discarding your order in progress…" | "We couldn't discard your order in progress." + **Try again** (the prompt stays) | — | Empty ticket |
| Ticket — buying power | (slice 1) | (slice 1) | — | Label "Buying power" with the server's value and the hint "Cash available to buy, after your open buy orders." |
| Creating the preview | "Checking your order with the bank…" | "We couldn't check your order with the bank." + **Try again** + **Back to ticket** | — | Review step |
| Review step (loading by id) | "Loading your order review…" | "We couldn't load your order review." + **Try again** | — | Rows "Instrument", "Side" (Buy/Sell), "Quantity", "Order type" (Market/Limit/Stop), "Limit price" or "Stop price" (when the type has one), "Estimated value", "Fees", "Estimated total", "Exchange rate" ("1 {trading major currency} = {rate, 6 decimals} {cash currency}", only when currencies differ), "Valid until {HH:mm}"; **Confirm order** (no consent) or **Continue** (consent required); **Back to ticket** |
| Documents step | (as review) | (as review) | — | Text "Before you confirm, read the Key Information Document for this product."; checkbox "I have read the Key Information Document (KID) and accept it."; **Confirm order** (disabled until ticked); **Back** (to the review step) |
| Step indicator | — | — | — | "Step {n} of {total}: {label}". Labels: "Order", "Review", "Documents" (only when consent is required), "Confirmation". Total is 3 without consent, 4 with. |
| Placing | "Placing your order…" (**Confirm order** disabled and marked busy) | "We couldn't confirm whether your order was placed." + **Try again** (same preview id) | — | Confirmation |
| Confirmation | — | — | — | Heading "Order placed"; "Reference: {orderId}"; "Status: {Open\|Executed}" |
| Already placed | — | — | — | Heading "This order has already been placed"; "Reference: {orderId}"; "Status: {Open\|Executed}"; no **Confirm order** |
| Rejected (preview or confirmation) | — | — | — | Heading "The bank did not accept your order"; the reason text below; **Back to ticket** (draft kept) |
| Expired | — | — | — | "This order review has expired. Review your order again to get a current price." + **Back to ticket** (draft kept) |
| Not found | — | — | — | "We couldn't find this order review. It may have been discarded or replaced by a newer one." + **Back to ticket** (empty ticket) |

Reason texts (exact):

| Reason | Text |
|---|---|
| `insufficient-funds` | "You don't have enough buying power for this order." |
| `market-closed` | "The market for this instrument is closed. You can place the order when it opens." |
| `invalid-price` | "The bank did not accept the price of this order. Check the limit or stop price." |
| `position-exceeded` | "You are trying to sell more than you can sell from this position." |
| `price-changed` | "The price has changed since you reviewed this order. Review it again to see the new total." |

## Entry contract and state between micro-frontends

The flow lives entirely inside the banking product (level 3). The root shell owns the first URL segment and the finance shell the next (H5); the banking product owns the segments below its mount point. No other micro-frontend hands data to this flow or receives data from it.

**In (entry contract)**

| Piece | Where it arrives | Owner | Sensitive? |
|---|---|---|---|
| Preview id | One path segment of the review step (and of its documents sub-step), below the banking product's mount point: `…/review/{previewId}` and `…/review/{previewId}/documents` | Server creates it; banking product owns the segment | Not by itself: opaque, owner-checked on every request, carries no order data |
| Scenario name (tests and demos only) | `?scenario=<name>` query parameter, forwarded as `X-Lab-Scenario` | Lab test tooling; honoured only by the server's `faults` profile | No |

Nothing else about the order arrives in the URL, an entry object, storage or events.

**What the micro asks the server on entry**

| Entering | Request | Then |
|---|---|---|
| The ticket | Pending check (`GET /orders/previews/pending`) | Pending → resume prompt; none → ticket; error → error with **Try again** (never the ticket as if nothing were pending) |
| The review step with an id | Read the preview (`GET /orders/previews/{previewId}`) | See the table below |
| The review step without an id | Nothing | The app goes to the ticket, which runs the pending check |

| Answer to reading the preview | What the client sees |
|---|---|
| 200 | The review (or the documents step if that is the URL and consent is required; if consent is not required, the review) |
| 404 — unknown id, someone else's, discarded or replaced | Not found (identical in every case) |
| 400 — malformed id | Not found |
| 410 — expired (owner only) | Expired; **Back to ticket** restores the draft returned with the answer |
| 409 — already confirmed (owner only) | If it placed an order: Already placed with reference and status. If it was rejected: Rejected with that reason; **Back to ticket** restores the draft returned with the answer |
| 5xx, network failure, timeout | "We couldn't load your order review." + **Try again** |

**Out (exit contract)** — none. The flow navigates only inside the banking product's own routes and asks the shell for nothing.

**Channels**

| Data | Channel | Obligations | Sensor | Sensitive? |
|---|---|---|---|---|
| The preview (draft, prices, consent flag, expiry) | Backend | Server validates, stores, authorises every request (BR-3) | E2E against the server; server tests | Financial: never in URL, storage, events or logs |
| Which preview is on screen | URL id (opaque preview id) | No id → no data, by construction; every step re-reads the preview from the server on entry | Stale-data provocation in the levels smoke test | No |
| Whether something is pending | Backend (pending check) | Asked on every ticket entry; never cached across visits | E2E | No |
| Order outcome (reference, status, or reason) | Backend (409 answer replays it) | Single-use, atomic (BR-2) | Server tests; E2E | No |
| Ticket entries after **Back to ticket** | The micro's own in-memory state for the current visit | Not written to any storage; lost on reload (the pending check then offers the preview again) | Storage-ownership lint | Financial: memory only |
| KID acceptance tick | The micro's in-memory state | Not persisted; re-ticked after reload (BR-10) | E2E (AC-13) | No |

No shared store, no other micro's storage, no own storage in this flow.

**Cases** (each has an acceptance criterion)

| Case | Behaviour | AC |
|---|---|---|
| Reload on the review or documents step | The preview is read again by id; same numbers; tick cleared | AC-13 |
| Back button after confirming | The review URL reads the preview → 409 → Already placed; no second order possible | AC-25 |
| Back button from review to ticket | Ticket with the draft, no prompt (BR-6 exception) | AC-18 |
| Deep link (the owner opens the review URL in a new page) | Same as reload | AC-13 |
| Arriving without an id | Ticket with pending check | AC-23 |
| Unknown id / someone else's id | Not found, indistinguishable | AC-24 |
| Expired id | Expired, draft restorable | AC-17 |
| Two tabs | One order; the other tab sees Already placed; a newer preview in one tab makes the other's "not found" | AC-22, AC-18 |

## API contract

All endpoints under `/api/finance`, served by `finance-bff` (Java). The server's generated OpenAPI document is authoritative; this section is what it must express. Unchanged endpoints: `GET /instruments`, `GET /rates`, `GET /health`.

### Status code choices

| Code | Used for | Why |
|---|---|---|
| 200 with `outcome` | Previews and confirmations, including **business rejections** (`outcome: 'rejected'` + `reason`) | Kept from slice 1: a rejection is an answer about the order, not a failure of the request |
| 204 | Pending check with nothing pending; discard done | Nothing pending is a legitimate empty result, not an error; a discard has nothing to return |
| 400 | Malformed body or id; confirmation without a required consent | The request itself is wrong; retrying the same request cannot succeed |
| 404 | Unknown id, someone else's, discarded or replaced | One answer for all, so a client cannot probe for other clients' previews (BR-3) |
| 409 | Preview already confirmed (placed or rejected) | The request conflicts with the preview's current state; the body replays the first decision so a retry, a double click or a second tab learns the truth (BR-2) |
| 410 | Preview expired (owner only) | The resource existed and is permanently gone; distinguishing it from 404 lets the app say "expired" and restore the draft instead of "not found" |
| 5xx | Server failure | Problem Details; the app shows an error with **Try again** |

Check order for every request about a preview id: not the owner's or not known → 404; already confirmed → 409; expired → 410; otherwise proceed. The server keeps the outcome of used and expired previews for at least **24 hours** so retries and reloads get 409/410; after that they answer 404.

### Endpoints

| Method and path | Request | Responses |
|---|---|---|
| `GET /cash-account` | — | 200 `CashAccount`; `available` is now the **buying power** (cash minus reservations of open buy orders, BR-9) |
| `POST /orders/previews` *(replaces `POST /orders/preview`)* | `OrderDraft` | 200 `PreviewOk` or `Rejection` (preview-time reasons: `insufficient-funds`, `market-closed`, `invalid-price`, `position-exceeded`); 400 `Problem` with `issues`. Creating a preview replaces the client's pending one (BR-7). |
| `GET /orders/previews/pending` | — | 200 `Preview` (the client's pending preview); 204 when none. Never returns expired, used, discarded or replaced previews, nor anyone else's. |
| `GET /orders/previews/{previewId}` | — | 200 `Preview`; 400; 404; 409 `Problem` + `draft` + (`orderId`, `orderStatus`) or `reason`; 410 `Problem` + `draft` |
| `DELETE /orders/previews/{previewId}` | — | 204 (deleted, or already expired); 404; 409 (already confirmed; body as for GET) |
| `POST /orders` | `PlaceOrderRequest` | 200 `OrderAccepted` or `Rejection` (confirm-time reasons: the four above plus `price-changed`); 400 (malformed, or `issues: ['consent-required']`); 404; 409; 410 — bodies as for GET |

Preview ids are random, at least 128 bits, URL-safe, and never equal to the literal `pending`.

`POST /orders` is atomic per preview id: concurrent calls are serialised; the first one re-validates (BR-5) and either places the order or rejects it, marking the preview used either way; every other call gets 409 with that outcome. A confirm-time rejection never creates an order.

### Shapes

```
OrderDraft        { symbol, side: 'buy'|'sell', type: 'market'|'limit'|'stop', quantity, price?, cashAccountId }   // = today's OrderDraftRequest
Preview           { previewId, draft: OrderDraft, instrumentName,
                    estimatedValue: Money, fees: Money, estimatedTotal: Money,   // cash account currency; total includes fees
                    fxRate?,                                                     // as today: 1 unit of the trading major currency in the cash currency, 6 decimals; absent when equal
                    consentRequired: boolean, createdAt, expiresAt }             // RFC 3339 UTC
PreviewOk         Preview & { outcome: 'ok' }
PlaceOrderRequest { previewId, consentAccepted: boolean }
OrderAccepted     { outcome: 'accepted', orderId, status: 'open'|'executed' }    // unchanged
Rejection         { outcome: 'rejected', reason: 'insufficient-funds'|'market-closed'|'invalid-price'|'position-exceeded'|'price-changed' }
Problem           RFC 9457 { type, title, status, detail?, instance?, issues?,
                    draft?,                      // 409 and 410, owner only
                    orderId?, orderStatus?,      // 409 when the preview placed an order
                    reason? }                    // 409 when the preview was rejected at confirmation
```

Problem `type` values: `/problems/invalid-draft` (400, with `issues`, which gains `consent-required`), `/problems/malformed-request` (400), `/problems/preview-not-found` (404), `/problems/preview-already-used` (409), `/problems/preview-expired` (410), `/problems/server-error` (5xx).

Changes to today's contract: `POST /orders/preview` moves to `POST /orders/previews`; `PreviewOk` gains `draft`, `instrumentName`, `estimatedValue`, `createdAt`, `expiresAt`, and its `previewId` description changes from "confirming it twice returns the same order" to single-use with 409; `PlaceOrderRequest` gains `consentAccepted`; `Rejection.reason` gains `price-changed`; `Problem` gains `draft`, `orderId`, `orderStatus`, `reason` and the issue `consent-required`; `POST /orders` gains 409 and 410; `CashAccount.available` description becomes buying power after reservations.

No rule here is computed on both sides (expiry, price-changed tolerance and reservations are server-only; the app shows the server's values), so **no change to the shared reference cases** is needed.

### Server obligations without a UI

The server identifies the client on every request (today the lab's demo client; once finance sign-in exists, the signed-in client). Server tests (`npm run server:test`) must prove, with a controllable clock where time matters: another client gets 404 on read, discard and confirm and never sees the preview as pending; N concurrent confirmations produce exactly one order and N−1 × 409 with the same outcome; market previews expire at the configured time (default 3 min, config outside 2–5 min refused at start-up); limit/stop previews expire at session close; no preview outlives session close; a new preview replaces the pending one; each re-validation reason (including the 1 % price-changed boundary: exactly 1 % accepted, beyond refused, a move in the client's favour accepted, for buys and sells); a placed open buy reduces `available` by its estimated total and an executed or cancelled one releases it; and that scenarios are ignored when the `faults` profile is off.

### New server scenarios (`faults` profile, `X-Lab-Scenario`)

Existing scenarios keep their meaning. The server adds:

| Scenario | Effect |
|---|---|
| `confirm-rejected:insufficient-funds`, `confirm-rejected:market-closed`, `confirm-rejected:invalid-price`, `confirm-rejected:position-exceeded`, `confirm-rejected:price-changed` | The preview succeeds normally; `POST /orders` returns that rejection and marks the preview used |
| `preview-expired` | `GET /orders/previews/{id}` and `POST /orders` answer 410 with the draft; the pending check answers 204 |
| `preview-not-found` | Read, discard and confirm answer 404 |
| `place-server-error` | The **first** `POST /orders` for a preview answers 500 without placing; later calls behave normally |
| `place-error-after-placing` | The **first** `POST /orders` for a preview places the order, then answers 500; later calls get 409 with that order |
| `place-no-response` | The **first** `POST /orders` for a preview answers only after 30 s, without placing; later calls behave normally |
| `pending-check-error` | `GET /orders/previews/pending` answers 500 |
| `preview-load-error` | `GET /orders/previews/{id}` answers 500 |
| `discard-error` | `DELETE /orders/previews/{id}` answers 500 |

A network failure is still provoked only in the browser (Playwright `route.abort()`). Reload, coming back, two tabs, double click and replacement need no scenario: the server's real state produces them.

## Acceptance criteria

AC-5 – AC-12 keep the numbers and intent approved in slice 1, made precise for the server-side preview. AC-13 onwards are new.

**Review**
- **AC-5** — Given a valid draft, when the client presses **Review order**, then "Checking your order with the bank…" is shown, then the review step, whose URL's only order-related part is one opaque id segment (no symbol, quantity, price or amount in the URL), showing instrument, side, quantity, order type, price if any, estimated value, fees, estimated total, "Valid until {HH:mm}" and, for an instrument in another currency, the exchange rate.
- **AC-6** — Given the ticket's buying-power check warned, when the client presses **Review order**, then the draft is still sent to the bank (the warning does not block) and whatever the bank answers is shown: a preview is shown normally; a rejection shows its reason. *(Against the lab server the bank is at least as strict as the warning, so E2E sees the rejection path; the "preview shown" path is covered by a component test.)*
- **AC-7** — Given the preview requires consent, when the review is shown, then the step indicator reads "Step 2 of 4: Review" and shows **Continue**; when the client presses it, the documents step shows "Step 3 of 4: Documents", the KID checkbox, and **Confirm order** disabled until it is ticked; and when confirmed, the request carries `consentAccepted: true`.
- **AC-8** — Given the preview needs no consent, then the step indicator reads "Step 2 of 3: Review", **Confirm order** is on the review step and no documents step is shown or counted.
- **AC-9** — Given the server rejects the preview (each of `insufficient-funds`, `market-closed`, `invalid-price`, `position-exceeded`), then "The bank did not accept your order" and that reason's text are shown, and **Back to ticket** returns to the ticket with every entry kept.
- **AC-10** — Given creating the preview fails (server error or network failure), then "We couldn't check your order with the bank." with **Try again** and **Back to ticket** is shown; when the client presses **Try again** and the server now answers, the review is shown.

**Confirmation**
- **AC-11** *(review and sign straight away)* — Given the review of a fresh preview without consent, when the client presses **Confirm order**, then "Placing your order…" is shown, exactly one confirmation request is sent carrying that preview id, and "Order placed" is shown with "Reference: {orderId}" and "Status: {Open|Executed}" from the server.
- **AC-12** — Given the confirmation fails (`place-server-error`, or a network failure), then "We couldn't confirm whether your order was placed." with **Try again** is shown; when the client presses **Try again**, the request is sent again with the same preview id and "Order placed" is shown. Given instead the order was placed but the answer was lost (`place-error-after-placing`), when the client presses **Try again**, then "This order has already been placed" is shown with the reference and status of that one order.

**Reload and resuming**
- **AC-13** *(reload on the review step)* — Given the client is on the review step (or documents step, with the box ticked), when the page is reloaded, then "Loading your order review…" is shown, then the same preview with the same numbers and expiry, no new preview is created, and the KID box is unticked.
- **AC-14** *(leave and come back within the expiry)* — Given the client created a preview and left the flow, when the client opens the ticket again before the expiry, then "Checking for an order in progress…" is shown, then the resume prompt with that preview's summary; the ticket is not shown and nothing navigates until the client chooses; when the client presses **Continue**, the review step for the same preview id is shown.
- **AC-15** — Given the resume prompt, when the client presses **Discard**, then the preview is deleted on the server, an empty ticket is shown, opening the ticket again shows no prompt, and the old review URL shows "We couldn't find this order review. It may have been discarded or replaced by a newer one."
- **AC-16** *(come back and something changed)* — Given the client continued a pending preview from the prompt, when the client confirms and the server refuses it (`confirm-rejected:price-changed`; likewise `confirm-rejected:insufficient-funds`), then "The bank did not accept your order" with that reason's text is shown, **Back to ticket** returns to the ticket filled with the preview's draft, and opening the ticket again shows no prompt.
- **AC-17** *(come back after expiry)* — Given a preview has expired, when the client opens the ticket, then no prompt is shown; when the client opens the old review URL (or presses **Confirm order** on a review left open past expiry), then "This order review has expired. Review your order again to get a current price." is shown and **Back to ticket** returns to the ticket filled with that draft.
- **AC-18** *(start buying something else while one is pending)* — Given the client is on the review of preview A, when the client presses **Back to ticket** (or the browser's back button), then the ticket shows A's draft without a prompt; when the client changes the instrument and presses **Review order**, then a review with a new id B is shown, A's review URL shows the not-found message, and opening the ticket in a fresh page offers only B.

**Concurrency and failures at confirmation**
- **AC-19** *(double click on confirm)* — Given the review, when the client double-clicks **Confirm order**, then the button is disabled and marked busy after the first click, exactly one confirmation request is sent, and "Order placed" is shown with one reference.
- **AC-20** *(the market closes in between)* — Given a preview created while the market was open, when the client confirms and the server finds the market closed (`confirm-rejected:market-closed`), then the market-closed reason text is shown and **Back to ticket** keeps the draft; no order is placed.
- **AC-21** *(the server does not respond)* — Given the confirmation gets no answer (`place-no-response`), when 15 seconds pass, then "We couldn't confirm whether your order was placed." with **Try again** is shown; when the client presses **Try again**, the same preview id is sent and the server's answer is shown ("Order placed", or "This order has already been placed" if the first request had placed it).
- **AC-22** *(two tabs confirming the same preview)* — Given the same review is open in two tabs, when the client confirms in the first, then it shows "Order placed" with a reference; when the client then confirms in the second, then it shows "This order has already been placed" with the same reference and status, and only one order exists.

**Entry contract**
- **AC-23** — Given the review step is opened without an id, then no preview is requested and the ticket is shown after the pending check.
- **AC-24** — Given the review URL carries an id that is unknown, malformed or belongs to another client (`preview-not-found`), then "We couldn't find this order review. It may have been discarded or replaced by a newer one." and **Back to ticket** are shown, no order data is shown, and the message is the same in all three cases.
- **AC-25** — Given a preview was already confirmed, when its review URL is opened again (reload after confirming, or the browser's back button), then "This order has already been placed" with reference and status is shown and there is no **Confirm order**.

**Loading failures and buying power**
- **AC-26** — Given the pending check fails (`pending-check-error`, or a network failure), when the client opens the ticket, then "We couldn't check whether you have an order in progress." with **Try again** is shown and the ticket is not shown; pressing **Try again** repeats the check.
- **AC-27** — Given the resume prompt and discarding fails (`discard-error`), when the client presses **Discard**, then "We couldn't discard your order in progress." with **Try again** is shown, the prompt stays, and the preview is still offered when the ticket is opened again.
- **AC-28** — Given reading the preview fails (`preview-load-error`, or a network failure), when the review step is opened, then "We couldn't load your order review." with **Try again** is shown; pressing **Try again** reads it again.
- **AC-29** — Given the client placed a limit buy that is still open, when the client opens the ticket, then "Buying power" shows the previous value minus that order's estimated total, as returned by the server.

## Tasks

| ID | Task | Boundary | Covers |
|---|---|---|---|
| T-6 | Preview store with owner, expiry, one pending per client, 24 h outcome retention; the five preview/order endpoints; atomic single-use confirmation with re-validation; buying power after reservations; the new scenarios; server tests listed above; regenerate the OpenAPI document | finance-bff server and its generated contract | BR-1 – BR-9, BR-12 (server side), API contract |
| T-7 | Regenerate the contract types and update the banking API client for the new and moved endpoints | banking API client (generated) | API contract |
| T-8 | Ticket entry: pending check, resume prompt, Continue / Discard, keeping the draft on the way back, "Buying power" label | banking app | AC-14, AC-15, AC-18, AC-23, AC-26, AC-27, AC-29 |
| T-9 | Review step by preview id: create, read, every entry case, documents step, step indicator, rejection and expiry views | banking app; finance domain only if a rule appears | AC-5 – AC-10, AC-13, AC-17, AC-24, AC-25, AC-28 |
| T-10 | Confirmation: single request, busy state, 15 s timeout, Try again with the same id, 409/410 and confirm-time rejections | banking app | AC-11, AC-12, AC-16, AC-19 – AC-22 |
| T-11 | Test fixtures in the new API shapes | banking test fixtures | all |

## Out of scope

- The order list (modify / cancel) and any listing of previews; "saved orders".
- Finance sign-in. Until it exists the server's single demo client owns every preview; the owner rule is proven by server tests.
- Showing a countdown or disabling confirmation by the browser's clock (BR-4).
- Keeping ticket entries across a reload of the ticket itself (the pending check offers the preview instead).
- A "Review again" shortcut from the expired or price-changed views (the client goes back to the ticket).
- Real prices and real market hours beyond what the lab server simulates.

## Open questions

- (none)

```
HANDOFF
from: spec-writer
to: implementer
branch: feat/banking-review-slice-2
spec: specs/banking-review-server-preview.md
status: ready-for-approval
notes: Server first (T-6, T-7), then T-8 – T-10. Two money rules need careful review: price-changed tolerance (1 %, BR-5) and cash reservation by open buys (BR-9) — both reviewed and approved by Rubén on 3 Dec 2026; both server-only, no reference-case change. New faults scenarios are listed in "New server scenarios". POST /orders/preview moves to POST /orders/previews; repeated confirmation changes from "returns the same order" (200) to 409 replaying the first outcome.
```
