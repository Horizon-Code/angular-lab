import type { Currency, OrderIssue, OrderSide, OrderType, RateTable } from '@lab/finance-domain';
import type { components, paths } from './generated/finance-api';

/**
 * Contract of the finance API (`/api/finance`). The types are GENERATED from
 * the OpenAPI document the server publishes (contracts/finance/openapi.json),
 * never written by hand:
 *
 *   server code ──(OpenApiContractTest)──▶ openapi.json ──(npm run contract:generate)──▶ generated/finance-api.ts
 *
 * CI fails if either arrow is out of date. This file only gives the generated
 * schemas friendly names and checks they still agree with the domain types.
 */
export const FINANCE_API = '/api/finance';

type Schemas = components['schemas'];

export type Money = Schemas['Money'];
export type Instrument = Schemas['Instrument'];
export type CashAccount = Schemas['CashAccount'];
export type OrderDraftRequest = Schemas['OrderDraftRequest'];
export type PreviewResponse = Schemas['PreviewResponse'];
export type PreviewOk = Schemas['PreviewOk'];
/** A stored preview as its owner sees it (GET by id, pending check). */
export type Preview = Schemas['Preview'];
export type Rejection = Schemas['Rejection'];
export type RejectionReason = Rejection['reason'];
export type PlaceOrderRequest = Schemas['PlaceOrderRequest'];
export type PlaceOrderResponse = Schemas['PlaceOrderResponse'];
export type HealthResponse = Schemas['HealthResponse'];
/** A placed order as the server returns it (spec banking-orders). Prices in `tradingCurrency`; totals and fees in the cash account's. */
export type Order = Schemas['Order'];
export type PlacedOrderStatus = Order['status'];
/** `PATCH /orders/{orderId}`: the new TOTAL quantity, the price only when it changes, the version last read. */
export type OrderModification = Schemas['OrderModification'];
/** `POST /orders/{orderId}/cancellation`: the version last read. */
export type OrderCancellation = Schemas['OrderCancellation'];
/** Every error body (RFC 9457). `issues` only on an invalid order draft. */
export type Problem = Schemas['Problem'];

/** `GET /rates` answers `{ "USD->EUR": 0.92, ... }`; the domain's `RateTable` names the pairs. */
export type { RateTable };

// ── Compile-time checks: server enums and domain types must stay identical. ──
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

export type ContractChecks = [
  Assert<Same<Money['currency'], Currency>>,
  Assert<Same<Instrument['currency'], Currency>>,
  Assert<Same<OrderDraftRequest['side'], OrderSide>>,
  Assert<Same<OrderDraftRequest['type'], OrderType>>,
  Assert<Same<Order['side'], OrderSide>>,
  Assert<Same<Order['type'], OrderType>>,
  Assert<Same<Order['tradingCurrency'], Currency>>,
  // The server adds one confirm-time issue the draft validator never produces.
  Assert<Same<NonNullable<Problem['issues']>[number], OrderIssue | 'consent-required'>>,
  // The rates the server sends can be used wherever the domain expects a RateTable.
  Assert<paths['/api/finance/rates']['get']['responses'][200]['content']['application/json'] extends RateTable ? true : false>,
];
