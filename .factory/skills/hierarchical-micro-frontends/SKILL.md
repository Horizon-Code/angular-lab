---
name: hierarchical-micro-frontends
description: Build or review Angular micro-frontends composed as a tree of up to three levels with Native Federation v4 — one federation runtime, a manifest per host, remotes exposing ./routes, routes and menu from the manifest, fail-soft loading, and state passed between micro-frontends through declared contracts. Use when a task adds or changes a remote, a host, federation config or manifests, cross-micro navigation, or data that one micro-frontend hands to another. Not for code that lives entirely inside one micro-frontend.
license: MIT
metadata:
  author: angular-agent-factory
  version: "0.3"
  checked: "Angular 22.3 · @angular-architects/native-federation 22.3.0 · @softarc/native-federation 4.12.0 · December 2026"
  builds-on: "lucamezzalira/mfe-skills (MIT) — install its reviewing-mfe-boundaries skill alongside this one"
---

# Hierarchical micro-frontends (Native Federation v4)

This skill adds what nobody publishes: **nesting**. Boundary rules in general come from Luca Mezzalira's `reviewing-mfe-boundaries` skill (eight rules from *Building Micro-Frontends*, O'Reilly), which `install.sh` installs next to this one. Load it for any boundary question; this skill covers what changes when micro-frontends are nested.

## Apply on every activation (no file load needed)

| # | Rule | Check in code | Sensor |
|---|---|---|---|
| H1 | **Tree of at most three levels**: root shell → area shell → product. Depth 2 only as a vertical split by routes, where each level is a full host of its area | A remote is mounted only through a route (`loadChildren`), never inside another micro's component; no level 4 | Review; smoke test of the levels |
| H2 | **One federation runtime**: only the bootstrapped app calls `initFederation()`; nested hosts receive the instance through DI and register their remotes with `initRemoteEntry` | `initFederation` appears only in each app's `main.ts`, which runs only when that app is bootstrapped | Smoke test: one copy of each shared package |
| H3 | **A manifest per host**: each host resolves its own remotes at runtime | Remote URLs live in `federation.manifest.json` (or the host's own resolver), never in code or build config | Review |
| H4 | **Expose `./routes` only**, loaded through **one shared helper** that turns a failure into an error route | Remotes expose a `Routes` array; hosts call the helper, not the runtime directly | Review |
| H5 | **Routes and menu come from the manifest** (routing ownership): the root shell owns the first URL segment; each area shell owns the next | Adding an area or product is a manifest change, not a code change in the host | Review |
| H6 | **Every level fails soft**: a remote that does not load shows an error with retry for its area; the rest works | The helper's fallback route; each level tested with its remote down | Smoke test with a remote down |
| H7 | **Each micro-frontend also starts alone** | `ng serve <micro>` works; standalone `main.ts` initialises its own runtime | Review |
| H8 | **Share once**: Angular, RxJS, NgRx and `libs/shared/*` as singletons, versions per the project's declared strategy | `federation.config.js` shares them; versions agree | `node .factory/sensors/shared-versions.mjs` |
| H9 | **State between micro-frontends goes through declared contracts** — an *entry contract* in, an *exit contract* out — never through a shared store or storage | See `references/state-between-micro-frontends.md`; every spec that crosses micros fills its "Entry contract" section | Storage-ownership lint; shell-events lint; stale-data provocation in the smoke test |
| H10 | **Everything a micro-frontend configures its own way (HttpClient and its interceptors, CSRF, session) is provided in its routes, never `providedIn: 'root'`.** Under a host, `root` is the shell's injector: an HTTP service there uses the shell's `HttpClient`, without the micro-frontend's interceptors (timeouts, headers, auth) | Product services listed in the `providers` of the remote's routes; no `@Injectable({ providedIn: 'root' })` that uses `HttpClient` or `httpResource` in remote code | `no-root-http-in-remote` lint (provoked); E2E against the federated app — a component test with one `HttpClient` cannot see it |
| H11 | **The entry file imports nothing shared before `initFederation()`**: only the federation runtime and relative files; everything else through `import('./bootstrap')`. Otherwise the app stays blank, with no build error | `main.ts` of each app | `bootstrap-entry-imports` lint (provoked); smoke test |

## When to load a reference

- Nesting rules and how they reconcile with Mezzalira's rule 7 → `references/nesting.md`
- Native Federation v4 wiring (runtime, DI token, manifests, helper, standalone mode) → `references/native-federation-v4.md`
- Routes and menu from the manifest → `references/routes-from-manifest.md`
- Passing data or reacting across micro-frontends → `references/state-between-micro-frontends.md` (**a proposal with defaults**, not yet validated against real cases)

## Sensors this skill expects

Installed by the factory in `.factory/sensors/`; the project declares what they run against (templates are installed if absent):

- `shared-versions.mjs` + `factory.federation.json` — shared packages agree across independently built apps.
- `eslint-micro-frontends.mjs` — no direct `localStorage`/`sessionStorage` outside a declared, owned wrapper; the root shell never subscribes to domain events; no `HttpClient`-using service in `root` in code that runs under a host (H10).
- `smoke-levels.spec.mjs` + `factory.levels.json` (Playwright, with the project's apps running) — every declared level loads; one copy of each shared package; a level keeps working with a remote down; a stale stored value is ignored when the URL brings no identifier. _Runs in the factory's CI against the sandbox's real three-level federation build, in Chromium (the stale-data case cannot fail there: the sandbox keeps no flow state)._
- Sheriff: the contracts library (types and tokens only, tag `type:contracts`) depends on nothing but contracts (provoked).

ESLint order matters: spread `microFrontendRules(...)` **before** `domainPurity(...)`, so the domain's stricter restricted globals win on domain files. Sheriff only checks code reachable from the declared entry points.
