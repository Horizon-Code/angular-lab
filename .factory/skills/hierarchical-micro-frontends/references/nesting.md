# Nesting: when a micro-frontend may host others

## The rule (own, from the factory's design session)

1. **At most three levels**: root shell (level 1) → area shell (level 2) → product (level 3).
2. **Depth 2 is allowed only as a vertical split by routes.** Each level is a complete host of its area: it owns a URL segment, its layout and navigation, and loads the next level through a route (`loadChildren`).
3. **Never a remote inside another micro-frontend's component.** No horizontal composition of remotes inside a remote.
4. **Every level fails soft** on its own: a level-3 failure shows an error inside the level-2 layout; a level-2 failure shows an error inside the root layout.
5. **Each level also starts alone**, as its own bootstrapped app.

## How it reconciles with Mezzalira's rule 7

Mezzalira's rule 7 (coarse-grained micro-frontends) treats nesting deeper than one level — a micro-frontend inside a micro-frontend — as a violation, because it multiplies coupling, loading waterfalls and failure modes. The factory keeps the intent and narrows the exception:

| Mezzalira's concern | Why the hierarchical tree avoids it |
|---|---|
| A child depends on its parent's internals | Each level only receives the federation runtime (a platform service) and a route. It never imports the parent's code (Sheriff universal rule 1). |
| Loading waterfalls | One level per URL segment; each level loads only when the user navigates into it. |
| Cascading failures | Each level has its own fail-soft fallback. |
| Many micro-frontends per view | One product per view: the levels above contribute only layout and navigation. |

If a team wants two products on one screen, that is horizontal composition: it falls under Mezzalira's rules for multiple micro-frontends per view (events between peers, the shell does not listen to domain events), and still no level 4.

## Signs of a violation

- A component template or `ViewContainerRef` that mounts a remote.
- A level-3 remote that loads another remote.
- A host that reaches into a child's routes or state instead of loading its `./routes`.
