// Domain-purity lint from angular-agent-factory (universal rule 2).
// It applies only to the paths declared in factory.domain.json (libs/*/domain/src).
//
// Lab decision: test files (*.spec.ts) are excluded. They live next to the rules
// but never ship, and they need test tooling (vitest, node:fs for the shared
// reference cases). Sheriff still keeps them out of production: no entry point
// reaches a spec. (Asked the factory to make this the default.)
import tseslint from 'typescript-eslint';
import { domainPurity } from './.factory/sensors/eslint-domain.mjs';

const TESTS = ['**/*.spec.ts'];

export default [
  { ignores: ['dist/**', '.angular/**', 'node_modules/**', 'server/**', '.factory/**', '.claude/**', '.agents/**'] },
  ...domainPurity({ parser: tseslint.parser, root: import.meta.dirname }).map((c) => ({ ...c, ignores: [...(c.ignores ?? []), ...TESTS] })),
];
