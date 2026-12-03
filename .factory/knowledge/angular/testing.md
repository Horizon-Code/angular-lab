# Testing

_Checked against Angular 22.3 · December 2026_

## Pyramid

- **Domain (Vitest):** every business rule, every edge (zero, negative, rounding, currency mismatch). Fast and exhaustive.
- **Components (Vitest + Angular Testing Library style):** behaviour visible to the user — what renders in each state, what is enabled, what is emitted.
- **E2E (Playwright):** one test per acceptance criterion, including unhappy paths, with failures provoked the way the project declares (below).

## Rules

- Test names describe behaviour, not methods.
- Query by role and accessible name (`getByRole('button', { name: 'Apply code' })`), not by CSS class.
- Every async view gets tests for loading, error (with retry), empty and data.
- No arbitrary sleeps. Wait for what the user would wait for.
- No snapshot tests for logic; snapshots only for stable, intentional markup if ever.

## Failure scenarios: the project declares how they are provoked

The factory does not assume a mechanism. Each project states it in its `AGENTS.md`, in a section called **Failure scenarios**, and the tester uses exactly that. Common choices, and when each fits:

| Mechanism | Fits when | Watch out |
|---|---|---|
| `HttpTestingController` (component tests) | Testing what a component shows for each response, without a server | Covers the client only; the contract can drift unless types come from the server's schema |
| Test server with fault injection behind a test-only profile (e.g. a header or query parameter honoured only in that profile) | There is a real backend and E2E should run against it | Prove with a test that the injection is ignored when the profile is off |
| Mock API with named scenarios (`success`, `rejected:<reason>`, `server-error`, `network-error`, `slow`, `empty`) | No backend yet, or the frontend must be demoable alone | The mock is test support: it must never reach production (universal rule 3 of the Sheriff template, proven by a provocation) |

Whatever the mechanism, tests provoke each declared scenario through the declared mechanism; they never stub `fetch` by hand. Cover at least: success, business rejection, server error, network failure, slow response and empty data.
