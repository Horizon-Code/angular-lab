# Workflow

How a request becomes a merged feature. Each step has one owner, one output and one gate.

## 1. Spec — `spec-writer`

- **Input:** a short request ("Let a customer apply a discount code at checkout").
- **Output:** `specs/<area>-<feature>.md` from [templates/spec.md](templates/spec.md).
- **Gate:** a person approves the spec (a PR comment or merge of the spec file), or the project's `AGENTS.md` records that this approval is delegated and to whom. Open questions block the next step.
- If the feature crosses micro-frontends, the spec fills "Entry contract and state between micro-frontends".

## 2. Implementation — `implementer`

- **Input:** the approved spec.
- **Output:** a branch `feat/<area>-<feature>` with code and unit tests.
- **Gate:** `build`, `lint` and unit tests pass locally; every acceptance criterion maps to code.
- **Skills:** `angular-developer` always; `hierarchical-micro-frontends` and `reviewing-mfe-boundaries` when the task touches federation; the others listed in [agents/implementer.md](agents/implementer.md).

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

The blocks are enforced by the **guard** (`.factory/hooks/guard.mjs`), a hook that runs before every tool call and denies, with a reason the model can read, edits, `git push` and PR creation while a block exists. It also, always, denies agents any change to the sensors that judge them (`factory.checks.json`, `factory.provocations.json`, `factory.domain.json`, `factory.federation.json`, `factory.levels.json`, `eslint.config.*`, `.factory/`, `.claude/settings*.json`, and any `protectedPaths` the project adds in `factory.checks.json`, `sheriff.config.ts` in the list that `install.sh` proposes), any access to `.factory/state/` and to `unlock`, and lets only the reviewer subagent record a diagnosis. There is one block per workspace. Shell commands are inspected with patterns, which is best effort; the independent backstop is CI with a protected branch.

## 3. Review — `reviewer`

- **Input:** the diff and the spec.
- **Output:** review notes with a verdict: `approve` or `changes requested`, each note tied to a line and to a rule in [AGENTS.md](AGENTS.md).
- **Gate:** the [checklist](agents/reviewer.md#checklist) passes, with the sensors run by the reviewer itself, not taken from the hand-off. Changes go back to the implementer; maximum three rounds before a person steps in.
- **Also:** diagnoses a partial block from the stop hook (step 2).

## 4. Tests — `tester`

- **Input:** the approved diff.
- **Output:** Playwright tests, one per acceptance criterion, including the unhappy paths (server rejects, network fails, empty data), with failures provoked the way the project declares in its `AGENTS.md` ("Failure scenarios"). When a browser is available, `ng-verify-feature` records evidence per criterion.
- **Gate:** all tests green in CI. A failing test that reveals a bug goes back to the implementer with a reproduction.

## 5. Sensors in CI — the backstop that does not depend on the agent

Every pull request runs, in the project's CI:

- the checks of `factory.checks.json` (the same ones as the stop hook);
- `node .factory/sensors/provoke.mjs` — each declared rule is broken in a throwaway copy and the sensor must fail for that reason (and pass on clean code);
- `node .factory/sensors/shared-versions.mjs` — shared packages agree across independently built micro-frontends;
- the smoke test of the levels (`smoke-levels.spec.mjs`), with the apps running.

Branch protection on `main` makes these required. Without it, CI informs but does not prevent.

## 6. Pull request and merge — a person is accountable

- The PR description uses [templates/pull-request.md](templates/pull-request.md): spec link, acceptance-criteria table, sensors, screenshots, risks.
- **A person is accountable for everything that merges.** They either merge it themselves, or **delegate the merge** in writing (in the project's `AGENTS.md`) under conditions: the independent reviewer approved, every check on the pull request is green — CI and external checks such as secret scanning, and `main` is protected so a red check cannot be merged. Under that delegation an agent may merge; it reads every check on the pull request, not only the CI jobs, and never merges with a red one, never relaxes a sensor to get green, and never approves its own work as reviewer.
- The person reads the summary of what merged (decisions that change architecture are explained to them in three lines) and can revert.

## Hand-off format

Every agent ends its turn with a short block the next agent can read:

```
HANDOFF
from: implementer
to: reviewer
branch: feat/catalog-discount-code
spec: specs/catalog-discount-code.md
status: ready
notes: AC-4 (expired code) uses the declared "rejected:expired" failure scenario.
```
