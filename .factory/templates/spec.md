# Spec: <area> — <feature>

Status: draft | ready-for-approval | approved
Owner: <name>
Related: <links to previous specs, issues>

## Goal

<One sentence from the user's point of view.>

## Glossary

| Term | Meaning |
|---|---|
| | |

## Business rules

| ID | Rule | Frontend informs / backend decides |
|---|---|---|
| BR-1 | | |

## States

| View | Loading | Error | Empty | Data |
|---|---|---|---|---|
| | | | | |

## Entry contract and state between micro-frontends

_Fill only if the feature receives data from, or hands data to, another micro-frontend or the shell. Defaults and reasons: skill `hierarchical-micro-frontends`, reference "state between micro-frontends"._

**In (entry contract)**

| Piece | Where it arrives (URL segment / query / entry object) | Owner | Sensitive? |
|---|---|---|---|
| | | | |

**Out (exit contract)** — what this micro asks the shell to do (navigate to …, with which identifiers).

**Channels**

| Data | Channel (backend · URL id · platform context · typed event · own storage scoped to a flow id) | Obligations | Sensor | Sensitive? |
|---|---|---|---|---|
| | | | | |

Never a shared store, never another micro's storage; sensitive data never in the URL, storage or events.

**Cases** — reload · back button · deep link · arriving without an identifier · expired identifier · two tabs.

## Acceptance criteria

- **AC-1** — Given …, when …, then …
- **AC-2** — …

## Tasks

Small steps, each with the files or folders it may touch (its boundary). The implementer works one task at a time; a task that needs to cross its boundary goes back to the spec.

| ID | Task | Boundary | Covers |
|---|---|---|---|
| T-1 | | | AC-… |

## Out of scope

-

## Open questions

- (empty means the spec is ready)
