# Workflow

How a request becomes a merged feature. Each step has one owner, one output and one gate.

## 1. Spec — `spec-writer`

- **Input:** a short request ("Let a client place a limit order to buy an ETF").
- **Output:** `specs/<area>-<feature>.md` from [templates/spec.md](templates/spec.md).
- **Gate:** a human approves the spec (a PR comment or merge of the spec file). Open questions block the next step.

## 2. Implementation — `implementer`

- **Input:** the approved spec.
- **Output:** a branch `feat/<area>-<feature>` with code and unit tests.
- **Gate:** `build`, `lint` and unit tests pass locally; every acceptance criterion maps to code.

The `lint` of this gate includes **domain purity** (universal rule 2): an ESLint block from `.factory/sensors/eslint-domain.mjs`, applied to the paths in `factory.domain.json`, that rejects Angular, RxJS, NgRx, browser APIs and any package not on the project's approved list inside the domain.

### The stop hook: up to three attempts, then a block

The checks of the gate are not left to the agent's word. The project declares them in `factory.checks.json` (name and command of each; `install.sh` proposes a first list from `package.json`: lint, type-check, fast tests). When the implementer says it is done, the **stop hook** (`.factory/hooks/stop.mjs`) runs them. A `SessionStart` hook records the commit the session started from: that is the baseline the agent's changes are measured against.

| Situation | What happens |
|---|---|
| Nothing changed since the last check | Nothing is re-run or counted (a question-and-answer turn costs nothing; code already red at the baseline — the merge-base with the default branch — is not blamed on the agent; stopping again on unchanged red work keeps the agent working). |
| Checks pass | The agent may stop. The attempt counter for the branch goes back to 0. |
| Failure 1 or 2 | The output goes back to the implementer, which keeps working. |
| Failure 3 | **Partial block**: no edits, no push, no PR. The evidence (HEAD, diff, sensor output) is saved in `.factory/state/evidence/` and a line is written to the sensor log. |
| Partial block | The **reviewer** diagnoses (it does not write code) and records one verdict with `node .factory/hooks/factory-lock.mjs diagnose`: `fix` (sees the problem and the fix → edits reopen for **one** extra attempt, with the reviewer's note), `no-fix` (→ total block), or `spec-or-sensor` (the fix would change the spec or relax a sensor → total block: an agent does not relax its own rules). |
| Extra attempt | Pass → the partial block is lifted. Fail → **total block**. |
| Total block | No edits, no push, no PR. Only a person lifts it, from their own terminal, and must classify the cause: `factory-lock unlock --cause agent\|spec\|sensor --note "..."`. It is logged. |

The blocks are enforced by the **guard** (`.factory/hooks/guard.mjs`), a hook that runs before every tool call and denies, with a reason the model can read, edits, `git push` and PR creation while a block exists. It also, always, denies agents any change to the sensors that judge them (`factory.checks.json`, `factory.provocations.json`, `factory.domain.json`, `eslint.config.*`, `.factory/`, `.claude/settings*.json`, and any `protectedPaths` the project adds in `factory.checks.json`, `sheriff.config.ts` in the list that `install.sh` proposes), any access to `.factory/state/` and to `unlock`, and lets only the reviewer subagent record a diagnosis. There is one block per workspace. Shell commands are inspected with patterns, which is best effort; the independent backstop is CI with a protected branch.

## 3. Review — `reviewer`

- **Input:** the diff and the spec.
- **Output:** review notes with a verdict: `approve` or `changes requested`, each note tied to a line and to a rule in [AGENTS.md](AGENTS.md).
- **Gate:** the [checklist](agents/reviewer.md#checklist) passes. Changes go back to the implementer; maximum three rounds before a human steps in.
- **Also:** diagnoses a partial block from the stop hook (step 2).

## 4. Tests — `tester`

- **Input:** the approved diff.
- **Output:** Playwright tests, one per acceptance criterion, including the unhappy paths (server rejects, network fails, empty data).
- **Gate:** all tests green in CI. A failing test that reveals a bug goes back to the implementer with a reproduction.

## 5. Pull request — human

- The PR description uses [templates/pull-request.md](templates/pull-request.md): spec link, acceptance-criteria table, screenshots, risks.
- A person reviews and merges. Agents never merge their own work.

## Hand-off format

Every agent ends its turn with a short block the next agent can read:

```
HANDOFF
from: implementer
to: reviewer
branch: feat/banking-limit-order
spec: specs/banking-limit-order.md
status: ready
notes: AC-4 (market closed) uses the mock-api "closed" scenario.
```
