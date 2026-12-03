// Domain-purity lint from angular-agent-factory (universal rule 2).
// It applies only to the paths declared in factory.domain.json (libs/*/domain/src).
//
// Lab decision: test files (*.spec.ts) are excluded from the purity rules. They live
// next to the rules, never ship, and need test tooling (vitest, node:fs for the
// shared reference cases). Neither sensor checks specs themselves (Sheriff only
// walks code reachable from an entry point): the reviewer covers them. To keep that
// from becoming a bypass, domain code may not import a spec.
// (Asked the factory to make the spec exclusion its default.)
import tseslint from 'typescript-eslint';
import { domainPurity } from './.factory/sensors/eslint-domain.mjs';
import { microFrontendRules } from './.factory/sensors/eslint-micro-frontends.mjs';

const TESTS = ['**/*.spec.ts'];
const DOMAIN = ['libs/*/domain/src/**/*.ts'];

/** Domain code must not import a spec: specs are outside the purity lint. */
const noSpecImports = {
  meta: { type: 'problem', messages: { spec: 'Domain code must not import a test file ({{source}}).' } },
  create(context) {
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source === 'string' && /\.spec(\.ts)?$/.test(source)) {
        context.report({ node, messageId: 'spec', data: { source } });
      }
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check, ImportExpression: check };
  },
};

export default [
  { ignores: ['dist/**', '.angular/**', 'node_modules/**', 'server/**', '.factory/**', '.claude/**', '.agents/**'] },
  // Layer 4 (state between micro-frontends): storage ownership, the root shell ignores domain events. Before domainPurity.
  ...microFrontendRules({ parser: tseslint.parser, root: import.meta.dirname }),
  ...domainPurity({ parser: tseslint.parser, root: import.meta.dirname }).map((c) => ({ ...c, ignores: [...(c.ignores ?? []), ...TESTS] })),
  {
    files: DOMAIN,
    ignores: TESTS,
    languageOptions: { parser: tseslint.parser },
    plugins: { lab: { rules: { 'no-spec-imports': noSpecImports } } },
    rules: { 'lab/no-spec-imports': 'error' },
  },
];
