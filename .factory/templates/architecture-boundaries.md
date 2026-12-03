# Architecture boundaries

> Source of truth for this workspace's architecture, read by people and by agents **before** they create, move or connect libraries. `AGENTS.md` keeps only the red lines and a link here; this document holds the detail; `sheriff.config.ts` enforces it. Pattern adopted from Manfred Steyer (Angular Architects), *AI-Assisted Coding: Architecture as an Executable Contract* (2026).
>
> Created from the angular-agent-factory template. Replace every _EXAMPLE_ with your own decision and write who decided it and why.

## Red lines (always; enforced by the factory)

1. An app never imports another app; apps meet at runtime.
2. The domain is pure: business rules only, no framework, no browser APIs, only approved packages (`factory.domain.json`).
3. Test support and development bootstraps never reach production code.

## Areas (EXAMPLE)

| Area | Owns | May use |
|---|---|---|
| `shared` | design system, utilities, contracts | — |
| `<area>` | its features, domain, data access, test support | itself and `shared` |

## Library types and how they depend (EXAMPLE)

`feature → ui, domain, data-access, util, contracts` · `data-access → domain, util, contracts` · `ui → ui, util` · `domain → domain`.

## Where new code goes

- A business rule → `libs/<area>/domain`.
- A call to the server → `libs/<area>/data-access`.
- A reusable presentational component → `libs/shared/ui` (or the area's `ui` if it is area-specific).
- A screen or flow → `libs/<area>/feature`, exposed by the app's routes.

## Decisions

| Decision | Who / when | Why |
|---|---|---|
| _EXAMPLE_ Areas do not share security services | | |
