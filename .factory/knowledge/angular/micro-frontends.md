# Micro-frontends: hierarchical Native Federation

_Checked against Angular 22.3 and Native Federation 22.3.0 (core 4.12.0) · December 2026_

**The rules now live in the layer-4 skill:** [`skills/hierarchical-micro-frontends`](../../skills/hierarchical-micro-frontends/SKILL.md), installed into `.claude/skills/` by `install.sh` and loaded by the implementer and the reviewer when a task touches federation. It builds on Luca Mezzalira's `reviewing-mfe-boundaries` skill (MIT), installed alongside it. This page is the summary.

## Shape: a tree of at most three levels

```
shell                        level 1 — root host: auth shell, top navigation, loads area shells
└── <area>-shell             level 2 — a business area (e.g. retail, health…): its own navigation, loads its products
    └── <area>-<product>     level 3 — a product journey (e.g. checkout, catalog…)
```

## The rules in one line each

1. At most three levels; depth 2 only as a vertical split by routes, each level a full host.
2. One federation runtime: only the bootstrapped app initialises it; nested hosts get it through DI.
3. A manifest per host; no remote URLs in code.
4. Remotes expose `./routes`, loaded by one shared helper that fails soft.
5. Routes and menu come from the manifest: adding an area is configuration.
6. Every level fails soft and also starts alone.
7. Share Angular, RxJS, NgRx and `libs/shared/*` once, with a declared version strategy.
8. State between micro-frontends goes through an entry contract and an exit contract; never a shared store or shared storage ([decision procedure](../../skills/hierarchical-micro-frontends/references/state-between-micro-frontends.md), a proposal with defaults).

## Pitfalls

- Two copies of Angular at runtime after a version drift between builds: the shared-versions sensor and the smoke test catch it.
- A nested host calling `initFederation()` again: a second runtime; "singletons" break.
- A value in `sessionStorage` read by a flow that did not write it: stale data. Use the URL and the backend; scope own storage to a flow id.
- Global styles leaking between micros: use design-system tokens; avoid global selectors in remotes.
