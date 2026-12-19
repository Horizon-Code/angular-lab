# Architecture boundaries

> Source of truth for this workspace's architecture, read by people and by agents **before** they create, move or connect libraries. `AGENTS.md` keeps only the red lines and a link here; this document holds the detail; `sheriff.config.ts` (boundaries) and `eslint.config.mjs` with `factory.domain.json` (domain purity, storage ownership) enforce it. Pattern adopted from Manfred Steyer (Angular Architects), *AI-Assisted Coding: Architecture as an Executable Contract* (2026), via angular-agent-factory.

## Red lines (always; enforced by the factory)

1. An app never imports another app; apps meet at runtime (Native Federation).
2. The domain is pure: business rules only, no framework, no browser APIs, only approved packages (`factory.domain.json`).
3. Test support never reaches production code.

## Levels

`shell` (1, industry-agnostic) → `<industry>-shell` (2, owns the industry's session) → `<industry>-<product>` (3). Never a fourth level (a convention the reviewer checks; no sensor enforces it).

## Areas

| Area | Owns | May use |
|---|---|---|
| `shared` | design system and remote loading (`libs/shared/ui`); utilities and contracts when they exist | only `shared` |
| `finance` | `finance-shell`, `finance-banking`, `libs/finance/domain` (rules shared by the industry), `libs/finance/security` (the finance session) | itself and `shared` |
| product `finance-banking` | the banking app, its API client `libs/finance/data-access`, its test fixtures, a future `libs/finance/banking-domain` | itself, its area and `shared` |

## Library types and how they depend

`app (level 3) → ui, util, contracts, platform, domain, security, data-access` · `app (level 2) → ui, util, contracts, platform, domain, security` (never a product's code) · `app (level 1) → ui, util, contracts, platform` · `data-access → domain` · `ui → ui, util, contracts` · `domain → domain` · `testing → data-access, domain, testing`.

## Where new code goes

A new library outside the patterns already declared in `sheriff.config.ts` (e.g. the first `security`, `util`, `contracts` or `<product>-domain` library) must first get its module and tags there — a person does it — or `lint:arch` fails.


- A business rule of the whole industry → `libs/finance/domain`. A rule only one product uses → `libs/finance/<product>-domain`.
- A call to the server → the product's API client (`libs/finance/data-access` for banking). The contract types are generated from `contracts/finance/openapi.json`, never written by hand.
- A rule that exists on the server too → also a case in `contracts/finance/reference-cases.json` (a person approves it).
- A reusable presentational component → `libs/shared/ui`.
- A screen or flow → the product app (`projects/finance-banking/src/app`), exposed through its `./routes`.
- A new industry (root shell) or product (industry shell) → an entry in that host's manifest (`projects/shell/public/federation.manifest.json`, `projects/finance-shell/public/finance.manifest.json`) plus the new micro-frontend; the host's code does not change.
- Login and session of an industry → `libs/<industry>/security`, provided in the industry shell's routes, never in the root.
- Test data in the API's shape → `projects/<industry>-<product>/src/testing`.

## Decisions

| Decision | Who / when | Why |
|---|---|---|
| `libs/finance/security` tagged `area:finance`, `type:security`; provocation "the root shell imports finance security" | Rubén, 19 Dec 2026 (phase 5) | The rule above, made executable: Sheriff refuses the import, and a test proves `FinanceSession` is not a root service |
| Each industry has its own authentication; industries never share a token. The session lives in the industry shell (level 2), not in the root | Rubén, design session 21–22 Nov 2026 | With one federation runtime, a global security service would be a single instance for every industry |
| Permission table: design and utilities → everyone; platform and contracts → everyone; an area's security and domain → that area; a product's domain and API client → that product; an app → nobody | Rubén, design session 21–22 Nov 2026 | Industries and products can evolve and deploy without breaking each other |
| The finance API client belongs to the banking product; crypto will have its own | Rubén, 2 Dec 2026 | Each product deploys its backend contract without touching the other |
| Provoked tests are written when the code they protect exists, never with empty placeholder libraries | Rubén, 2 Dec 2026 | No code that does nothing; pending cases are listed in the project status |
| Agents never edit sensors or shared rules; they propose the change and a person approves it | Rubén, 2 Dec 2026 | An agent must not loosen the rules that judge it |
