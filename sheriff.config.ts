import { SheriffConfig } from '@softarc/sheriff-core';

/**
 * Architecture as an executable contract (Sheriff, Angular Architects), in the
 * vocabulary of angular-agent-factory v0.2. Every rule says where it comes from.
 *
 * Tags
 *   app                           every deployable application
 *   level:1 | level:2 | level:3   root shell · industry shell · product
 *   area:<industry> | area:shared which industry owns the code
 *   product:<industry>-<product>  code that belongs to one product only
 *   type:ui | type:util | type:contracts | type:platform | type:security | type:domain | type:data-access | type:testing
 *   runtime:prod | runtime:test   ships to users · test support (fixtures, fakes)
 *
 * Limits: Sheriff only checks code reachable from an entry point, so specs and test
 * fixtures are not checked themselves (the reviewer covers them); it does check that
 * production code never reaches them.
 *
 * Sheriff checks, for EVERY tag of the importing module, that its rule accepts
 * at least one tag of the imported module. Each provocation in
 * factory.provocations.json proves one rule still fails when broken (CI:
 * `npm run lint:provoke`).
 */
export const config: SheriffConfig = {
  enableBarrelLess: true,

  // Code not reachable from an entry point is not checked: list every bootstrap and every exposed federation entry.
  entryPoints: {
    shell: 'projects/shell/src/main.ts',
    'finance-shell': 'projects/finance-shell/src/main.ts',
    'finance-shell-remote': 'projects/finance-shell/src/app/remote.routes.ts',
    'finance-banking': 'projects/finance-banking/src/main.ts',
    'finance-banking-remote': 'projects/finance-banking/src/app/remote.routes.ts',
  },

  modules: {
    'projects/shell/src': ['app', 'level:1', 'area:shared', 'runtime:prod'],
    'projects/<area>-shell/src': ['app', 'level:2', 'area:<area>', 'runtime:prod'],
    'projects/<area>-<product>/src': ['app', 'level:3', 'area:<area>', 'product:<area>-<product>', 'runtime:prod'],
    'projects/<area>-<product>/src/testing': ['area:<area>', 'product:<area>-<product>', 'type:testing', 'runtime:test'],
    'libs/shared/ui/src': ['area:shared', 'type:ui', 'runtime:prod'],
    'libs/<area>/domain/src': ['area:<area>', 'type:domain', 'runtime:prod'],
    // A product's own business rules, when it needs some (none yet). Area names have no hyphens.
    'libs/<area>/<product>-domain/src': ['area:<area>', 'product:<area>-<product>', 'type:domain', 'runtime:prod'],
    // An industry's session (phase 5): owned by the industry, used by its shell and its products only.
    // Approved by Rubén, 19 Dec 2026.
    'libs/<area>/security/src': ['area:<area>', 'type:security', 'runtime:prod'],
    // The finance API client belongs to the banking product (lab table: "a product's API client → only that product").
    'libs/finance/data-access/src': ['area:finance', 'product:finance-banking', 'type:data-access', 'runtime:prod'],
  },

  depRules: {
    // factory · universal 1 — an app never imports another app; apps meet at runtime (Native Federation).
    // Origin: Luca Mezzalira (micro-frontend boundaries), Manfred Steyer (Angular Architects).
    app: ({ toTags }) => !toTags.includes('app'),

    // factory · universal 2 — the domain is pure: it depends only on domain code.
    // Framework, browser and package imports are checked by the domain-purity lint (eslint.config.mjs).
    'type:domain': ({ toTags }) => toTags.includes('type:domain'),

    // factory · universal 3 — test support never reaches production code.
    'runtime:prod': ({ toTags }) => !toTags.includes('runtime:test'),
    'runtime:test': ({ toTags }) => !toTags.includes('app'),

    // ── Lab permission table (design session 21–22 Nov 2026, Rubén) ──
    // Design and utilities → everyone · platform and contracts → everyone.
    'type:ui': ['type:ui', 'type:util', 'type:contracts'],
    // Root shell: industry-agnostic. Shared design, utilities, contracts and platform only.
    'level:1': ['type:ui', 'type:util', 'type:contracts', 'type:platform'],
    // Industry shell: everything shared, plus its industry's domain and security. A product's own
    // domain or API client is denied by the area rule below (it carries a product tag).
    'level:2': ['type:ui', 'type:util', 'type:contracts', 'type:platform', 'type:domain', 'type:security'],
    // Products compose freely; the area and product rules below decide whose code.
    'level:3': ['type:*'],
    // An area's domain and security → only that area. Shared code sees no area.
    // A product's domain and API client → only that product: product-tagged code is denied to
    // every importer that does not carry the same product tag (industry shell and area domain included).
    'area:*': ({ from, fromTags, toTags }) =>
      (toTags.includes(from) || toTags.includes('area:shared')) &&
      toTags.filter((t) => t.startsWith('product:')).every((t) => fromTags.includes(t)),
    'product:*': ({ from, toTags }) => toTags.includes(from) || !toTags.some((t) => t.startsWith('product:')),
    // The API client speaks the domain's language.
    'type:data-access': ['type:domain'],
    // Test fixtures use the shapes of the API and the domain.
    'type:testing': ['type:data-access', 'type:domain', 'type:testing'],

    root: [],
    noTag: [],
  },
};
