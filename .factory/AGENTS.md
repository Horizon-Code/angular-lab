# AGENTS.md — house rules

Every agent in this factory reads this file first. If a rule here conflicts with a generic best practice, this file wins. If it conflicts with the target repository's own `AGENTS.md` or `CLAUDE.md`, the target repository wins.

## Scope and honesty

- Do the task you were given and nothing more. Do not refactor unrelated code.
- If the spec is ambiguous, stop and list the open questions instead of guessing.
- Never claim a test passes, a build is green or a requirement is covered without having run or checked it.

## Angular baseline (v20+)

Generic Angular comes from the source, not from this file: use the official [`angular-developer` skill](https://angular.dev/ai/agent-skills) and the Angular CLI MCP server (`ng mcp`, tool `get_best_practices`) for the version the target repository runs. Check the version first; defaults change between majors (e.g. OnPush is the default from v22 and must not be set explicitly; Signal Forms are preferred for new forms from v22).

House deltas on top of the official guidance:

- Zoneless apps; on v20–21 set `ChangeDetectionStrategy.OnPush` explicitly.
- Feature state with NgRx Signal Store when it is shared across components; plain signals otherwise. See [knowledge/angular/state.md](knowledge/angular/state.md).
- RxJS only where streams are the natural model (websockets, debounced input, complex async orchestration); convert at the edges with `toSignal` / `toObservable`.
- Strict TypeScript. No `any`; discriminated unions for states.

## Architecture

- Before creating, moving or connecting libraries, read the project's architecture boundaries (`docs/architecture-boundaries.md`, linked from its `AGENTS.md`). Sheriff enforces them.
- Micro-frontends are loaded with Native Federation. When a task touches federation, load the `hierarchical-micro-frontends` skill (summary in [knowledge/angular/micro-frontends.md](knowledge/angular/micro-frontends.md)): a micro never imports another micro's code, only shared libraries.
- Business rules live in `libs/<domain>/domain` as pure, framework-free TypeScript with unit tests ([domain purity](knowledge/angular/domain-purity.md), enforced by a lint). Components call them; they do not re-implement them.
- Never edit the sensors that judge your work (checks, lint and architecture configs, provocations); if one seems wrong, stop and say so.
- UI components come from the shared design system (`libs/shared/ui`). Do not create one-off styled buttons, inputs or dialogs.
- The `libs/*` paths in this file and in `knowledge/` are the factory's default layout. A target repository that uses other names maps them in its own `AGENTS.md`.

## UX rules that are easy to get wrong

- **The frontend informs, the backend decides.** Client checks warn and guide; they never block an action the server might accept. The server's answer is final.
- **Never show an error as an empty state.** A failed request renders an error with a retry, not "You have no items".
- Money is a value plus a currency. Compare amounts only in the same currency; minor units (e.g. pence vs pounds) are different currencies for comparison purposes.
- A step indicator counts only the steps the user actually sees.
- Every async view has three explicit states: loading, error, data (and empty when data is legitimately empty).

## Accessibility

- Every interactive element is reachable and operable by keyboard, with a visible focus.
- Form fields have labels; errors are announced (`aria-live` or `aria-describedby`).
- Colour is never the only carrier of meaning.

## Tests

- Unit tests (Vitest) for domain functions and component logic; E2E tests (Playwright) for every acceptance criterion in the spec.
- Failure scenarios are provoked the way the target repository's `AGENTS.md` declares (section "Failure scenarios"); see [knowledge/angular/testing.md](knowledge/angular/testing.md). Do not assume a mock API.
- Test names describe behaviour: `shows an error with retry when the quote request fails`.
- No snapshot tests for logic.

## Git

- One feature per branch: `feat/<area>-<short-name>`. Conventional commits.
- Every change ends in a pull request that links its spec and lists how each acceptance criterion is covered.
- Never commit secrets, real customer data or code copied from a private codebase.
