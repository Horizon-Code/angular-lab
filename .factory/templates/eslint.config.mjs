// Created by angular-agent-factory because the workspace had no ESLint config.
// Needs: npm i -D eslint typescript-eslint
// Add your own configs to the array; the domain-purity block applies only to the
// paths declared in factory.domain.json.
import tseslint from 'typescript-eslint';
import { microFrontendRules } from './.factory/sensors/eslint-micro-frontends.mjs';
import { domainPurity } from './.factory/sensors/eslint-domain.mjs';

// Order matters: domain purity goes LAST, so its stricter restricted globals win on domain files.
export default [
  ...microFrontendRules({ parser: tseslint.parser, root: import.meta.dirname }),
  ...domainPurity({ parser: tseslint.parser, root: import.meta.dirname }),
];
