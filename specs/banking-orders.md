# Spec: banking — order list, detail, modify and cancel

Status: approved (19 Dec 2026, by the orchestrating session under the delegation in AGENTS.md; no open questions). Server work T-12 is in PR #15.
Owner: Rubén Pasamar
Related: [banking-review-server-preview](banking-review-server-preview.md) (placing an order; its reason texts, timeout and focus behaviour are reused here) · [docs/domain/finance-orders.md](../docs/domain/finance-orders.md) (journey step 6, rules 1, 5 and 6) · [docs/architecture-boundaries.md](../docs/architecture-boundaries.md) · server contract on branch `feat/order-lifecycle-server` (`OrdersController`, `OrderDto`, `OrderChangeRequests`, `ProblemDetailsAdvice`, `ChangeOrder`, `OrderAmendment`, `ExecutionSchedule`)

## Goal

As a signed-in client, I see every order I have placed and how much of each has executed, and while an order is still open I can change its quantity (and, if nothing has executed yet, its price) or cancel it, always on the bank's current version of the order, so I never act on an order that has changed without being told.

## Glossary

| Term | Meaning |
|---|---|
| Order list | The client's placed orders, newest first, as the server returns them. Previews are never in it. |
| Order reference | The order's id given by the server (e.g. `ORD-000042`). Shown to the client as "Reference". |
| Open | Placed, nothing executed yet. |
| Partly executed | Part of the quantity has executed; the rest (the **remaining quantity**) is still waiting to execute. |
| Executed | The whole quantity has executed. |
| Cancelled | The client cancelled it. What had executed before the cancellation stays executed. |
| Executed quantity / remaining quantity | How many shares have executed so far / how many are still to execute (0 once executed or cancelled). |
| Average executed price | The average price of what has executed, in the trading currency. |
| Fees charged | Fees the bank has charged on the order so far (once, at the first execution), in the cash account's currency. |
| Changeable | The server's flag saying the order can still be modified or cancelled (open or partly executed). |
| Modify (amend) | Change an open or partly executed order: its total quantity and, for an open limit or stop order, its price. |
| Version | A number the server changes on every change to an order (an execution, a modification, a cancellation). Every modification or cancellation carries the version the client last saw. |
| Stale | The order shown on screen is older than the bank's: its version no longer matches. The server then refuses the change (409) and returns the order as it is now. |
| Trading currency | The currency the instrument is quoted in (some in minor units, e.g. `GBp`). Prices are in it; totals and fees are in the cash account's currency. |
| Problem Details | The standard error body (RFC 9457) the server uses for errors. |
| Scenario | A named behaviour the server's `faults` profile produces when asked through `X-Lab-Scenario` (in the app: `?scenario=<name>`), for tests and demos. |

## Business rules

| ID | Rule | Frontend informs / backend decides |
|---|---|---|
| BO-1 | **The list comes from the server, every time.** The order list is read from the server each time the client enters it and when the client presses **Refresh**; it is never kept from an earlier visit, never cached in storage and never polled. The app shows the orders in the order the server returns them (newest first). | Backend decides |
| BO-2 | **Empty is not an error (domain rule 6).** An empty list (200 `[]`) shows the empty state. A server error, network failure or timeout shows an error with **Try again** and never the empty-state text; an error is never shown as "no orders". | — |
| BO-3 | **What the client may change is the server's flag.** **Modify order** and **Cancel order** are shown only when the order's `changeable` is true. The app never derives it from the status or from the clock. | Backend decides |
| BO-4 | **What may change (domain rule 5).** Open limit or stop order: total quantity and price. Open market order: total quantity only (it has no price). Partly executed order (any type): only the remaining quantity; its price is shown but cannot be edited. The app sends the new **total** quantity: for a partly executed order, executed quantity + the remaining quantity the client typed. The price is sent only when the client changed it; otherwise it is left out (the server keeps it). | Frontend informs; backend decides (400 if broken) |
| BO-5 | **Checks the app makes before saving** (it has the data, so it blocks, as the ticket does): the quantity (or remaining quantity) is a whole number greater than zero; the price of an open limit/stop order is present and greater than zero; something actually changed. Tick size, buying power, position and the bank's own checks are **not** checked by the app: the server decides and the app shows its answer (BO-8). | Frontend blocks what it can know; backend decides the rest |
| BO-6 | **Every change carries the version on screen.** A modification or cancellation sends the `version` of the order as currently displayed. When the server answers with a newer order (any 200 or 409 carrying `order`, or a 422 carrying `order`), that order replaces the one on screen entirely — no merging with the old copy — and the next change uses its version. | Backend decides |
| BO-7 | **Stale or finished orders are explained, not hidden.** 409 `order-changed`: the app shows the current order returned by the server and says it changed; nothing was modified or cancelled; the client decides again. 409 `order-not-changeable`: the app shows the current order (executed or cancelled) and says it can no longer be changed. | Backend decides |
| BO-8 | **Bank refusals of a modification (422 `amendment-rejected`)** show "The bank did not accept this change", the reason text (same texts as [banking-review-server-preview](banking-review-server-preview.md#states)) and "Your order is unchanged."; the client's entries are kept so they can be corrected and saved again. | Backend decides |
| BO-9 | **Cancelling needs a confirmation step.** **Cancel order** opens a confirmation in the page that says exactly what will be cancelled and what stays executed; only **Yes, cancel order** sends the cancellation; **Keep order** sends nothing. *Decision:* the confirmation is an in-page section, not a dialog (the shared UI library has no dialog; this spec does not add one). | — |
| BO-10 | **Cancelling never undoes executions.** After a cancellation the order shows status Cancelled with its executed quantity unchanged; only the remaining quantity is cancelled. | Backend decides |
| BO-11 | **One request per press; retry is safe.** While a modification or cancellation is in flight, its button is disabled and marked busy; a double press sends one request. A server error, network failure or timeout shows an error with **Try again**, which resends the same request with the same expected version. If the first request had in fact been applied, the retry gets a 409 and BO-7 applies — never a second change. | Backend decides |
| BO-12 | **Timeout.** A request in these views that gets no answer within **15 seconds** is treated as a network failure (as in the review flow). | — |
| BO-13 | **Not found is one answer.** An unknown order, someone else's order (404) and a malformed reference (400 on read) show the same not-found view, with no order data. | Backend decides |
| BO-14 | **A newly placed order appears by asking the server.** Placing an order does not hand anything to the list. *Decision:* the list and the confirmation are different views of the same micro-frontend, never visible together, so no event is published: the list learns about the new order because it re-reads the server on entry (BO-1); a list already open (e.g. in another tab) learns about it on **Refresh**. No event bus, no shared store, no storage. | Backend decides |
| BO-15 | **Money and prices as received.** Estimated total and fees charged are shown in the cash account's currency as the server returns them; limit/stop price and average executed price are shown in the order's trading currency. The app computes no money value (no new estimate before saving a modification: the server returns the new estimated total). | Backend decides |
| BO-16 | **Shared UI and wording.** Every button comes from the shared UI library. The action that leaves the modify form without saving is **Back to order**, never "Cancel" (it would be confused with cancelling the order). (Checked in review, not by E2E.) | — |
| BO-17 | **Status is never colour only.** Every status is shown as its text ("Open", "Partly executed", "Executed", "Cancelled"). | — |

## States

Money is shown as in the review flow (`1,650.20 EUR`). Prices: number with 2 to 6 decimals and the trading currency code (`128.40 USD`, `1,250.50 GBp`). Quantities: whole numbers, no decimals. Dates: `d MMM y, HH:mm` in the browser's time zone (e.g. `19 Dec 2026, 22:18`).

Status texts (exact): `open` → "Open", `partially-executed` → "Partly executed", `executed` → "Executed", `cancelled` → "Cancelled". Side: "Buy" / "Sell". Type: "Market" / "Limit" / "Stop".

| View | Loading | Error | Empty | Data |
|---|---|---|---|---|
| Order list (heading "Your orders"; link **Buy or sell** to the ticket; **Refresh**) | "Loading your orders…" | "We couldn't load your orders." + **Try again** | "You have no orders yet." | One entry per order, in server order. Each entry is one link to the order's detail whose accessible name contains the reference, and shows: "{Buy\|Sell} {instrument name} ({symbol})"; "{Market\|Limit\|Stop} · {executed} of {quantity} executed"; the status text; "Estimated total {money}"; "Placed {date}"; "Reference: {orderId}" |
| Order detail (heading "Order {orderId}"; link **Back to your orders**; **Refresh**) | "Loading this order…" | "We couldn't load this order." + **Try again** | — | Rows "Status", "Instrument" ("{name} ({symbol})"), "Side", "Order type", "Quantity" (total), "Executed" ("{executed} of {quantity}"), "Remaining" (only when changeable), "Limit price" / "Stop price" (when the order has a price), "Average executed price" (when present), "Estimated total", "Fees charged", "Placed" ({createdAt}), "Last updated" ({updatedAt}); the status note below; **Modify order** and **Cancel order** only when changeable |
| Not found (detail or modify URL) | — | — | — | "We couldn't find this order." + link **Back to your orders** |
| Modify form (heading "Modify order {orderId}") | "Loading this order…" | "We couldn't load this order." + **Try again** | — | Read-only rows "Instrument", "Side", "Order type"; for a partly executed order also "Executed" ("{executed} of {quantity}"). Field "Quantity" (open) or "Remaining quantity" (partly executed), prefilled with the server's quantity / remaining quantity. Open limit/stop: field "Limit price" / "Stop price", prefilled. Partly executed limit/stop: read-only row "Limit price" / "Stop price" and the hint "The price of a partly executed order can't be changed." Market: no price. **Save change** (primary) · **Back to order** |
| Saving a modification | "Saving your change…" (**Save change** disabled and busy) | "We couldn't confirm whether your change was saved." + **Try again** | — | Detail with the returned order and the message "Your order has been modified." |
| Modification refused (422) | — | — | — | On the modify form, entries kept: heading "The bank did not accept this change"; the reason text; "Your order is unchanged." |
| Modification invalid (400) | — | — | — | On the modify form, entries kept: "The bank couldn't process this change. Check the quantity and price." |
| Cancel confirmation (on the detail) | — | — | — | Heading "Cancel this order?"; text (open): "{Buy\|Sell} {quantity} {instrument name}. Nothing has executed yet, so the whole order will be cancelled."; text (partly executed): "{Buy\|Sell} {instrument name}. {executed} of {quantity} have already executed and stay executed. The remaining {remaining} will be cancelled."; **Yes, cancel order** (primary) · **Keep order** |
| Cancelling | "Cancelling your order…" (**Yes, cancel order** disabled and busy) | "We couldn't confirm whether your order was cancelled." + **Try again** | — | Detail with the returned order and the message "Your order has been cancelled." |
| Changed elsewhere (409 `order-changed`, modify or cancel) | — | — | — | Detail with the order from the answer and the message "This order changed since you last saw it. Check it and try again if you still want to." |
| No longer changeable (409 `order-not-changeable`) | — | — | — | Detail with the order from the answer and the message "We couldn't make this change because the order is no longer open." |

Client checks on the modify form (exact; shown next to the field, nothing is sent):

| Check | Text |
|---|---|
| Quantity / remaining quantity empty, zero or negative | "Enter a quantity greater than zero." |
| Quantity / remaining quantity not whole | "Quantity must be a whole number of shares." |
| Price empty (open limit/stop) | "Enter a price for this order type." |
| Price zero or negative | "The price must be greater than zero." |
| Nothing changed | "You haven't changed anything yet." (next to **Save change**) |

Status notes on the detail (exact):

| Order | Note |
|---|---|
| Open | (none) |
| Partly executed | "Part of this order has executed. You can change or cancel only the remaining {remaining}." |
| Executed | "This order has been fully executed. It can no longer be modified or cancelled." |
| Cancelled, executed quantity > 0 | "This order was cancelled after {executed} of {quantity} had executed. What executed stays executed." |
| Cancelled, nothing executed | "This order was cancelled before anything executed." |

Reason texts for 422 (exact, as in the review flow): `insufficient-funds` "You don't have enough buying power for this order." · `market-closed` "The market for this instrument is closed. You can place the order when it opens." · `invalid-price` "The bank did not accept the price of this order. Check the limit or stop price." · `position-exceeded` "You are trying to sell more than you can sell from this position."

Entry points (exact): the ticket page shows a link **Your orders** in every state; the "Order placed" and "This order has already been placed" views show a link **View your orders**.

Focus (keyboard and screen readers, as in the review flow): when a view or message appears, focus moves to it — the error message of a failed load or save; the message after a modification, cancellation or 409; the heading "Modify order {orderId}" when the modify form opens; the heading "The bank did not accept this change" on a 422; the first invalid field on a blocked save; the heading "Cancel this order?" when the confirmation opens. **Keep order** returns focus to **Cancel order**. **Back to order** returns to the detail with focus on its heading. Loading messages are `role="status"`, errors `role="alert"`; field messages are tied to their field. Every element is reachable and operable by keyboard with a visible focus.

## Entry contract and state between micro-frontends

Everything lives inside the banking product (level 3), below its mount point (`/finance/banking`); the root shell and finance shell own the segments above it, as in the review flow. No other micro-frontend hands data to these views or receives data from them.

**In (entry contract)**

| Piece | Where it arrives | Owner | Sensitive? |
|---|---|---|---|
| Order list | Path `…/orders` | Banking product | No |
| Order reference | One path segment: `…/orders/{orderId}` (detail) and `…/orders/{orderId}/modify` | Server creates it; banking product owns the segment | Not by itself: a reference, owner-checked on every request (BO-13); carries no amounts |
| Scenario name (tests and demos only) | `?scenario=<name>`, forwarded as `X-Lab-Scenario` | Lab test tooling | No |

Nothing else about an order arrives in the URL, an entry object, storage or events. The cancel confirmation is not a URL: a reload closes it.

**What the micro asks the server on entry**

| Entering | Request | Then |
|---|---|---|
| The list | `GET /orders` | 200 with orders → list; 200 `[]` → empty state; 5xx, network failure, timeout → list error |
| The detail or the modify form | `GET /orders/{orderId}` | 200 → detail / form (the form prefilled from this answer; if the order is not changeable, the detail with its note instead of the form); 404 or 400 → not found; 5xx, network failure, timeout → load error |
| `…/orders/` with an empty id | Nothing | The list |

**Out (exit contract)** — none. Navigation stays inside the banking product (ticket ↔ list ↔ detail ↔ modify).

**Channels**

| Data | Channel | Obligations | Sensor | Sensitive? |
|---|---|---|---|---|
| Orders (quantities, prices, totals, status, version) | Backend | Read on every entry and Refresh (BO-1); the server authorises every request | E2E against the server; server tests | Financial: never in URL, storage, events or logs |
| Which order is on screen | URL (order reference) | No reference → no order data; detail and modify re-read the order on entry | E2E (reload, deep link, not found) | No |
| "An order was placed" | None — the list re-reads the backend on entry and Refresh (BO-14) | No event, no shared store, no storage | E2E (AC-5, AC-6) | No |
| Entries in the modify form | The form's in-memory state | Not persisted; a reload starts again from the server's values | E2E (AC-13) | Financial: memory only |
| Success / 409 messages | The view's in-memory state | Lost on reload or navigation (the order itself is re-read) | Review | No |

No shared store, no other micro's storage, no own storage.

**Cases** (each has an acceptance criterion)

| Case | Behaviour | AC |
|---|---|---|
| Reload on list, detail or modify | Re-read from the server; form starts from the server's values; confirmation closed | AC-13 |
| Deep link to a detail | Same as reload | AC-8 |
| Unknown, malformed or someone else's reference | Not found, identical | AC-11 |
| Back button after a change | The detail re-reads the order: current status shown | AC-13 |
| Two tabs (one changes, the other is stale) | 409 changed or not changeable; current order shown | AC-21, AC-23, AC-28 |
| The bank executes while the client looks | 409 changed with the partly executed order | AC-22 |
| New order placed (same tab / other tab) | Seen on entry / on Refresh | AC-5, AC-6 |

## API contract

All under `/api/finance`, served by `finance-bff`; the generated OpenAPI document is authoritative. Unchanged endpoints are as in the review flow. CSRF on changes and 401 → sign in are already handled by banking's HTTP client.

| Method and path | Request | Responses |
|---|---|---|
| `GET /orders` | — | 200 `Order[]`, newest first, `[]` when none |
| `GET /orders/{orderId}` | — | 200 `Order`; 400 malformed reference; 404 `/problems/order-not-found` |
| `PATCH /orders/{orderId}` | `OrderModification { quantity (new total), price? (omit = keep), expectedVersion }` | 200 `Order`; 400 `/problems/invalid-amendment` (optionally `issues`) or `/problems/malformed-request`; 404; 409 `/problems/order-changed` + `order`; 409 `/problems/order-not-changeable` + `order`; 422 `/problems/amendment-rejected` + `reason` + `order` |
| `POST /orders/{orderId}/cancellation` | `OrderCancellation { expectedVersion }` | 200 `Order` (status `cancelled`, executed part kept); 404; 409 `order-changed` / `order-not-changeable` + `order` |

```
Order { orderId, symbol, instrumentName, side: 'buy'|'sell', type: 'market'|'limit'|'stop',
        quantity, executedQuantity, remainingQuantity,
        price?, averageExecutedPrice?,                 // trading currency
        tradingCurrency,                               // NEW (see Server work needed)
        status: 'open'|'partially-executed'|'executed'|'cancelled', changeable: boolean,
        estimatedTotal: Money, feesCharged: Money,     // cash account currency
        version, createdAt, updatedAt }                // RFC 3339 UTC
```

The server checks a change in this order: not the client's or unknown → 404; not changeable → 409 `order-not-changeable`; stale version → 409 `order-changed`; amendment rules → 400; then validation and the bank's assessment → 422. Before every check it brings executions up to date, so a change can meet a version that moved because the bank executed part of the order.

The simulated bank executes (deterministic, from placement): market orders whole after 5 s; limit/stop orders, while the price condition holds (limit buy: market price ≤ limit; limit sell: ≥ limit; stop buy: ≥ stop; stop sell: ≤ stop), half (rounded down, at least 1) after 5 s and the rest after 65 s; otherwise they stay open. E2E tests rely on this to produce open, partly executed and executed orders.

No rule here is computed on both sides with money (BO-15), so **no change to the shared reference cases**. The client checks of BO-5 are the existing quantity and price rules of the ticket plus "something changed".

### Server work needed

1. **`tradingCurrency` on `Order`** (required string, the instrument's trading currency code exactly as `Instrument` gives it, e.g. `EUR`, `USD`, `GBp`). Needed because `price` and `averageExecutedPrice` are in the trading currency and the detail must show their unit (domain rule 2: `GBp` ≠ `GBP`); without it the detail would have to load the instrument list just for a currency code. Regenerate `contracts/finance/openapi.json`.
2. **New `faults` scenarios** (`X-Lab-Scenario`; existing ones keep their meaning). Each needs a server test, and none is active without the `faults` profile:

| Scenario | Effect |
|---|---|
| `orders-empty` | `GET /orders` answers 200 `[]`. Nothing else changes. |
| `place-held` | An order placed by `POST /orders` carrying this scenario never executes in the simulated bank (remembered per order id for the server's lifetime; later requests with any scenario keep it unexecuted). It stays open until modified or cancelled. Needed because an unheld market order executes after 5 s, too fast to open its modify form reliably. |
| `amendment-invalid` | `PATCH /orders/{id}` answers 400 `/problems/invalid-amendment` (detail "This change leaves the order as it is.") without changing the order. Needed because the app's own checks (BO-5) make a real 400 unreachable from the UI. |
| `change-no-response` | The **first** `PATCH /orders/{id}` or `POST /orders/{id}/cancellation` for each order id answers only after 30 s (504), without changing the order; later calls behave normally. |
| `cancel-error-after-cancelling` | The **first** `POST /orders/{id}/cancellation` for each order id cancels the order, then answers 500; later calls behave normally (so a retry gets 409 `order-not-changeable` with the cancelled order). |

Existing scenarios used here: `slow` (any request, ~1.5 s), `server-error` (any request answers 500 before doing anything), `rejected:{insufficient-funds|market-closed|invalid-price|position-exceeded}` (the bank's assessment of a modification refuses with that reason → 422). A network failure is provoked only in the browser (Playwright `route.abort()`). Stale versions, not-changeable orders, executions and two tabs need no scenario: the server's real state produces them. AGENTS.md "Failure scenarios" must list the new names.

## Acceptance criteria

E2E setup: a "below-market limit buy" is a limit buy priced under the instrument's current price (it stays open); an "at-market limit buy" is priced at or above it (half executes at 5 s, the rest at 65 s). Orders are placed through the ticket or the API.

**Order list**
- **AC-1** — Given the client has orders (`slow`), when the client opens `…/orders`, then "Loading your orders…" is shown, then the heading "Your orders" and one link per order in the server's order (newest first), each showing its side, instrument, "{type} · {executed} of {quantity} executed", status text, "Estimated total {money}", "Placed {date}" and "Reference: {orderId}".
- **AC-2** — Given the server returns no orders (`orders-empty`), when the list opens, then "You have no orders yet." and the link **Buy or sell** are shown, and "We couldn't load your orders." is not.
- **AC-3** — Given loading the list fails (`server-error`; separately, a network failure), when the list opens, then "We couldn't load your orders." with **Try again** is shown and "You have no orders yet." is not; when the scenario is lifted and the client presses **Try again**, the list is shown.
- **AC-4** — Given one order of each kind — open (below-market limit buy), partly executed (at-market limit buy, between 5 s and 65 s), executed (market buy after 5 s), cancelled — when the list opens, then their statuses read "Open", "Partly executed", "Executed", "Cancelled" and their executed counts match the server's (e.g. "Limit · 5 of 10 executed").

**Refresh after a new order**
- **AC-5** — Given the client places a below-market limit buy through the ticket and sees "Order placed", when the client presses **View your orders**, then the list is read from the server and its first entry has that reference and status "Open".
- **AC-6** — Given the list is open in tab A, when the client places an order in tab B, then tab A does not change by itself; when the client presses **Refresh** in tab A, then "Loading your orders…" is shown and the new order is the first entry.
- **AC-7** — Given the ticket, then a link **Your orders** opens the list; and from the list, **Buy or sell** opens the ticket.

**Order detail**
- **AC-8** — Given an open below-market limit buy, when the client opens its entry in the list (and, separately, opens `…/orders/{orderId}` directly in a new page), then "Loading this order…" is shown, then the heading "Order {orderId}", rows Status "Open", Instrument, Side, Order type "Limit", Quantity, Executed "0 of {quantity}", Remaining, "Limit price" with the trading currency, Estimated total, Fees charged, Placed, Last updated; no status note; **Modify order** and **Cancel order**.
- **AC-9** — Given a partly executed order, when its detail opens, then Status "Partly executed", Executed "{executed} of {quantity}", Remaining, "Average executed price" with the trading currency, Fees charged as returned, the note "Part of this order has executed. You can change or cancel only the remaining {remaining}." and both actions are shown.
- **AC-10** — Given an executed order, then its detail shows Status "Executed", the note "This order has been fully executed. It can no longer be modified or cancelled." and neither **Modify order** nor **Cancel order**. Given a cancelled order with nothing executed, the note "This order was cancelled before anything executed."; given one cancelled after a partial execution, "This order was cancelled after {executed} of {quantity} had executed. What executed stays executed."; neither action in both cases.
- **AC-11** — Given a reference that does not exist (`ORD-999999`), one that is malformed (`not%20valid!`), or an order of another client (placed as `ben`, opened as `ana`), when the client opens its detail or modify URL, then "We couldn't find this order." and **Back to your orders** are shown, no order data, identical in every case.
- **AC-12** — Given loading the order fails (`server-error`; separately, a network failure), when the detail opens, then "We couldn't load this order." with **Try again** is shown; **Try again** reads it again and shows the detail.
- **AC-13** — Given the client is on the modify form with edited entries (or on the detail with the cancel confirmation open), when the page is reloaded, then the order is read again, the form shows the server's values (edits gone) and the confirmation is closed; and given the client cancelled an order and then uses the browser's back button to its detail, the detail shows status "Cancelled" and no actions.

**Modify**
- **AC-14** — Given an open below-market limit buy of 10, when the client presses **Modify order**, then the form shows "Quantity" 10 and "Limit price" prefilled; when the client enters 12 and a new valid price and presses **Save change**, then "Saving your change…" is shown, exactly one `PATCH` is sent with `quantity: 12`, the new `price` and `expectedVersion` equal to the version displayed, and the detail shows "Your order has been modified.", Quantity 12, the new price and the estimated total returned by the server.
- **AC-15** — Given the same kind of order, when the client changes only the quantity and saves, then the request has no `price` and the price shown afterwards is unchanged.
- **AC-16** — Given a partly executed at-market limit buy of 10 with 5 executed, when the client opens **Modify order**, then the form shows "Executed" "5 of 10", the field "Remaining quantity" prefilled with 5, the limit price as read-only text with "The price of a partly executed order can't be changed." and no price field; when the client enters 3 and saves, then the request has `quantity: 8` and no `price`, and the detail shows Quantity 8.
- **AC-17** — Given an open market buy placed with `place-held`, when the client opens **Modify order**, then only "Quantity" is editable and no price is shown; changing it to a new whole number and saving sends no `price` and shows the new quantity.
- **AC-18** — Given the modify form of an open limit order, when the client presses **Save change** with, in turn, quantity 0, quantity 2.5, an empty price, a price of 0, and no change at all, then respectively "Enter a quantity greater than zero.", "Quantity must be a whole number of shares.", "Enter a price for this order type.", "The price must be greater than zero." and "You haven't changed anything yet." are shown, focus moves to the invalid field (to the message for "no change"), and no request is sent.
- **AC-19** — Given the server answers the modification with 400 (`amendment-invalid`), then "The bank couldn't process this change. Check the quantity and price." is shown on the form with the client's entries kept.
- **AC-20** — Given the bank refuses the modification (each of `rejected:insufficient-funds`, `rejected:market-closed`, `rejected:invalid-price`, `rejected:position-exceeded`), when the client saves, then "The bank did not accept this change", that reason's text and "Your order is unchanged." are shown on the form with the entries kept; and when the scenario is lifted and the client presses **Save change** again, the order is modified.
- **AC-21** *(stale tab)* — Given the same open order's detail is open in tabs A and B, when the client modifies it in B and then saves a modification in A, then A shows "This order changed since you last saw it. Check it and try again if you still want to." with the order as modified in B (its quantity and version), the form is closed, and a new **Modify order** in A starts from those values and succeeds.
- **AC-22** *(the bank executed in between)* — Given an at-market limit buy whose modify form was opened before 5 s had passed since placement, when the client saves after 5 s, then the changed-elsewhere message is shown with Status "Partly executed" and the executed quantity from the server; nothing was modified.
- **AC-23** *(no longer changeable)* — Given the same open order's detail is open in tabs A and B, when the client cancels it in B and then saves a modification in A, then A shows "We couldn't make this change because the order is no longer open.", Status "Cancelled" with its note, and no actions.
- **AC-24** — Given saving fails (`server-error` set just before **Save change**; separately, a network failure), then "We couldn't confirm whether your change was saved." with **Try again** is shown; when the scenario is lifted and the client presses **Try again**, the same request (same quantity, price and `expectedVersion`) is sent and "Your order has been modified." is shown.
- **AC-25** *(double submit)* — Given the modify form with a valid change (`slow`), when the client double-clicks **Save change**, then the button is disabled and marked busy after the first click and exactly one `PATCH` is sent.

**Cancel**
- **AC-26** — Given an open below-market limit buy, when the client presses **Cancel order**, then "Cancel this order?" and "{Buy} {quantity} {instrument name}. Nothing has executed yet, so the whole order will be cancelled." are shown with **Yes, cancel order** and **Keep order**; **Keep order** closes it and sends nothing; when the client opens it again and presses **Yes, cancel order**, then "Cancelling your order…" is shown, exactly one cancellation is sent with the displayed version, and the detail shows "Your order has been cancelled.", Status "Cancelled", "This order was cancelled before anything executed." and no actions; the list then shows it as "Cancelled".
- **AC-27** — Given a partly executed order of 10 with 5 executed, when the client presses **Cancel order**, then the confirmation reads "{Buy} {instrument name}. 5 of 10 have already executed and stay executed. The remaining 5 will be cancelled."; after **Yes, cancel order**, Status "Cancelled", Executed "5 of 10" and "This order was cancelled after 5 of 10 had executed. What executed stays executed." are shown.
- **AC-28** *(stale tab)* — Given the order's detail is open in tabs A and B, when the client modifies it in B and then confirms a cancellation in A, then A shows the changed-elsewhere message with B's values and the order is still open with **Cancel order** available; and when instead B had cancelled it, A shows "We couldn't make this change because the order is no longer open." with Status "Cancelled".
- **AC-29** — Given cancelling fails (`server-error` set just before **Yes, cancel order**; separately, a network failure), then "We couldn't confirm whether your order was cancelled." with **Try again** is shown and the order is still open on the server; **Try again** (scenario lifted) sends the same `expectedVersion` and shows "Your order has been cancelled.". Given instead the cancellation was applied but its answer was lost (`cancel-error-after-cancelling`), when the client presses **Try again**, then "We couldn't make this change because the order is no longer open." with Status "Cancelled" is shown, and the server has exactly one cancellation (the order's executed quantity unchanged).
- **AC-30** *(no answer)* — Given the cancellation gets no answer (`change-no-response`), when 15 seconds pass, then "We couldn't confirm whether your order was cancelled." with **Try again** is shown; **Try again** cancels the order and "Your order has been cancelled." is shown.
- **AC-31** *(double submit)* — Given the cancel confirmation (`slow`), when the client double-clicks **Yes, cancel order**, then it is disabled and marked busy after the first click and exactly one cancellation is sent.

**Keyboard and focus**
- **AC-32** — Given the list, when the client uses only the keyboard, then Tab reaches each order link and Enter opens its detail; Tab reaches **Cancel order**, Enter opens the confirmation and focus is on "Cancel this order?"; **Keep order** returns focus to **Cancel order**; confirming with Enter moves focus to "Your order has been cancelled.".
- **AC-33** — Given an open limit order's detail, when the client uses only the keyboard, then Enter on **Modify order** opens the form with focus on "Modify order {orderId}"; a blocked save moves focus to the invalid field and its message is announced; a 422 moves focus to "The bank did not accept this change"; a successful save moves focus to "Your order has been modified."; **Back to order** returns to the detail with focus on its heading.

## Tasks

| ID | Task | Boundary | Covers |
|---|---|---|---|
| T-12 | `tradingCurrency` on `Order`; the five new scenarios with server tests; regenerate the OpenAPI document; list the scenarios in AGENTS.md | finance-bff server, its generated contract, AGENTS.md "Failure scenarios" | Server work needed |
| T-13 | Regenerate contract types; banking API client: list, read, modify, cancel, with outcomes for 200 / 400 / 404 / 409 (both types, with the order) / 422 / failure | banking API client (generated) | API contract, BO-6, BO-11 – BO-13 |
| T-14 | The modify checks of BO-5 (whole quantity > 0, price > 0, something changed; total = executed + remaining) as pure rules with Vitest tests, reusing the ticket's quantity and price rules | finance domain | BO-4, BO-5 |
| T-15 | Order list with its four states, Refresh, entry links (**Your orders** on the ticket, **View your orders** on the placed views, **Buy or sell**) and the orders routes | banking app (routes and views) | AC-1 – AC-7, AC-32 |
| T-16 | Order detail with status notes, not found, load error, reload | banking app | AC-8 – AC-13 |
| T-17 | Modify form: prefill, client checks, save, every answer, busy state, Try again with the same request | banking app | AC-14 – AC-25, AC-33 |
| T-18 | Cancel confirmation, cancelling, every answer, busy state, Try again | banking app | AC-26 – AC-31, AC-32 |
| T-19 | Test fixtures in the `Order` shape; E2E support texts copied from this spec | banking test fixtures, `e2e/support` | all |

## Out of scope

- Live updates (polling, websockets, BroadcastChannel) of the list or the detail; the client presses **Refresh**.
- Filtering, sorting, searching or paging the list; a summary of positions or cash.
- A new estimated total or fee preview before saving a modification (the server returns it after saving); changing side, type, instrument, cash account or validity.
- A "Modify" or "Cancel" action directly in the list (only in the detail).
- Showing previews or "saved orders" in the list.
- An order-placed event between views or micro-frontends (BO-14): not needed while the list and the placement are separate views of one micro.
- A menu entry for the orders in the finance shell (navigation stays inside the banking product).
- Session expiry during these views (401 → sign in is already handled by banking's HTTP client and covered by the session spec's tests).

## Open questions

- (none)

```
HANDOFF
from: spec-writer
to: implementer
branch: feat/banking-orders
spec: specs/banking-orders.md
status: approved
notes: Server first (T-12: tradingCurrency on Order + five scenarios: orders-empty, place-held, amendment-invalid, change-no-response, cancel-error-after-cancelling), then T-13, T-14, T-15 – T-18. Decisions taken in the spec (approval delegated): cancel confirmation is an in-page section, not a dialog (no shared dialog exists); no order-placed event — the list re-reads the server on entry and on Refresh (state-between-micro-frontends procedure: different views of one micro → backend channel); after a 409 the form closes and the detail shows the order from the answer; a lost cancellation answer followed by Try again shows the not-changeable message (honest, no heuristic); the app blocks only what it can know (whole quantity, price > 0, no change) and leaves tick size, buying power and position to the server (422); modify sends the new TOTAL (executed + remaining typed for a partly executed order) and omits price unless changed; "Back to order", never "Cancel", leaves the form. No money rule computed in the frontend; no reference-case change.
```
