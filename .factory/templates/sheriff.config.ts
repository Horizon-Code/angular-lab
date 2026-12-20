import { SheriffConfig } from '@softarc/sheriff-core';

/**
 * Architecture as an executable contract — template from angular-agent-factory.
 * Sheriff: https://github.com/softarc-consulting/sheriff (Angular Architects).
 *
 * The factory REQUIRES that this table exists and is declared, and enforces
 * three universal rules (marked "factory · universal"). Everything marked
 * "EXAMPLE" is a starting point, not an opinion: replace it with your own
 * decision and write its origin next to it (who decided, when, why).
 *
 * Tag vocabulary
 *   app                     every deployable application
 *   level:1 | level:2 | level:3   position in a micro-frontend hierarchy (root shell, area shell, product)
 *   area:<name> | area:shared     business area that owns the code
 *   type:feature | type:ui | type:domain | type:data-access | type:util | type:contracts | type:testing | type:dev
 *   runtime:prod | runtime:dev | runtime:test
 *     prod = ships to users; dev = development bootstrap; test = test support (mocks, fakes, fixtures)
 *
 * How Sheriff reads depRules: for EVERY tag of the importing module, its rule
 * must accept at least one tag of the imported module. A function rule gets
 * { from, to, fromTags, toTags, ... }. Do not add a catch-all '*' key: it would
 * be OR-ed with the universal rules and could let violations through.
 */
export const config: SheriffConfig = {
  enableBarrelLess: true,

  // EXAMPLE — one entry per application bootstrap, per development bootstrap and per
  // exposed federation entry. Code not reachable from an entry point is not checked.
  entryPoints: {
    shell: 'projects/shell/src/main.ts',
  },

  // EXAMPLE layout (the factory's default). Adapt the paths; keep the tags.
  modules: {
    // An app's code and its development bootstrap (src/dev) are separate modules, so
    // the bootstrap may use test support and the app may not. Sheriff walks these
    // patterns as a tree; src/dev is matched below its app's src.
    'projects/shell/src': ['app', 'level:1', 'area:shared', 'runtime:prod'],
    'projects/shell/src/dev': ['area:shared', 'type:dev', 'runtime:dev'],
    'projects/<area>-shell/src': ['app', 'level:2', 'area:<area>', 'runtime:prod'],
    'projects/<area>-shell/src/dev': ['area:<area>', 'type:dev', 'runtime:dev'],
    'projects/<area>-<product>/src': ['app', 'level:3', 'area:<area>', 'runtime:prod'],
    'projects/<area>-<product>/src/dev': ['area:<area>', 'type:dev', 'runtime:dev'],
    'libs/shared/ui/src': ['area:shared', 'type:ui', 'runtime:prod'],
    'libs/shared/util/src': ['area:shared', 'type:util', 'runtime:prod'],
    'libs/shared/contracts/src': ['area:shared', 'type:contracts', 'runtime:prod'],
    'libs/<area>/feature/src': ['area:<area>', 'type:feature', 'runtime:prod'],
    'libs/<area>/domain/src': ['area:<area>', 'type:domain', 'runtime:prod'],
    'libs/<area>/data-access/src': ['area:<area>', 'type:data-access', 'runtime:prod'],
    'libs/<area>/testing/src': ['area:<area>', 'type:testing', 'runtime:test'],
  },

  depRules: {
    // factory · universal 1 — an app never imports another app; apps meet at runtime.
    // Origin: Luca Mezzalira (micro-frontend boundaries), Manfred Steyer (Angular Architects).
    app: ({ toTags }) => !toTags.includes('app'),

    // factory · universal 2 — the domain is pure: it depends only on other domain code.
    // Framework, browser and library imports are checked by the domain-purity lint.
    'type:domain': ({ toTags }) => toTags.includes('type:domain'),

    // factory · universal 3 — test support never reaches production. Only tests
    // (not traversed from the entry points) and the development bootstrap use it.
    // Production code also never imports a development bootstrap.
    'runtime:prod': ({ toTags }) => !toTags.includes('runtime:test') && !toTags.includes('runtime:dev'),
    // A development bootstrap may use test support and its OWN app — never another app (universal 1).
    'runtime:dev': ({ toTags, fromModulePath, toModulePath }) => !toTags.includes('app') || fromModulePath.startsWith(`${toModulePath}/`),
    'runtime:test': ({ toTags }) => !toTags.includes('app'),

    // EXAMPLE — the root shell is area-agnostic: shared UI, utilities and contracts only.
    'level:1': ['type:ui', 'type:util', 'type:contracts'],
    // EXAMPLE — area shells and products compose their area's libraries. 'type:*'
    // includes type:testing and type:dev on purpose: universal 3 alone keeps them
    // out of production, and its provoked tests prove it.
    'level:2': ['type:*'],
    'level:3': ['type:*'],

    // EXAMPLE — area isolation: an area sees itself and shared code, never another area.
    'area:*': ({ from, toTags }) => toTags.includes(from) || toTags.includes('area:shared'),
    //
    // EXAMPLE variant — if you add product tags ('product:<area>-<product>') for code that belongs
    // to one product only, the rule above lets any module of the area import it. Require the
    // importer to carry every product tag of the imported module instead (as angular-lab does):
    //   'area:*': ({ from, fromTags, toTags }) =>
    //     (toTags.includes(from) || toTags.includes('area:shared')) &&
    //     toTags.filter((t) => t.startsWith('product:')).every((t) => fromTags.includes(t)),
    //   'product:*': ({ from, toTags }) => toTags.includes(from) || !toTags.some((t) => t.startsWith('product:')),
    // and add a provocation: another product (or the area shell) importing that product's code.

    // EXAMPLE — layers inside an area.
    'type:feature': ['type:ui', 'type:domain', 'type:data-access', 'type:util', 'type:contracts'],
    'type:data-access': ['type:domain', 'type:util', 'type:contracts'],
    'type:ui': ['type:ui', 'type:util', 'type:contracts'],
    'type:util': ['type:util'],
    'type:contracts': ['type:contracts'],
    'type:testing': ['type:*'],
    'type:dev': ['type:*', 'app'],

    root: ['*'],
    noTag: ['*'],
  },
};
